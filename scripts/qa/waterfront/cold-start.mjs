#!/usr/bin/env node
// How long a first visit takes, over several cold loads, as a median and a 95th percentile.
//
// Each run starts a new browser with a new profile: no HTTP cache and no shader cache, as for a player
// who opens the game for the first time. A run reads the game's own numbers (waterfront/load-time/
// timings.js, window.__fcLoad.info()) at the first playable frame and again when the city has settled:
//   paint      page opened -> first paint (the start menu's picture)
//   play       Play Online pressed (or the page opened, on a direct start) -> the menu answers
//   blocked    of that, main thread busy
//   shader     of that, time inside the WebGL calls that wait for shader programs
//   programs   shader programs linked by then
//   settled    page opened -> the city round the start is complete
//   stalls     main-thread stalls of 250 ms or more between playable and settled: count, total, longest
// The 95th percentile of n runs is the value at rank ceil(0.95 n): with fewer than 20 runs it is the
// slowest run.
//
// Software WebGL (the default here, and the only renderer in the cloud) has no background shader
// compile, so the numbers that matter come from --chrome on a machine with a GPU.
//
// Usage:
//   pnpm build:waterfront /tmp/fog-city-site
//   node scripts/qa/waterfront/cold-start.mjs --dist /tmp/fog-city-site --runs 5 --chrome
// Options:
//   --dist <dir>    the build to serve (required)
//   --runs <n>      cold loads (default 5)
//   --query <q>     extra URL parameters, e.g. quality=high or earlyFrame=0
//   --settle <s>    longest wait for the settled city after the first frame (default 60; 0: do not wait)
//   --mbps <n>      download speed with 40 ms latency (default: no limit)
//   --chrome        installed Google Chrome with its real GPU (default: Playwright's Chromium with
//                   software WebGL; CHROMIUM_PATH names another binary)
//   --headed        show the window (some GPUs give a headless page less)
//   --json <file>   also write every run's numbers
//   --profile       one more load with a CPU profile of the main thread, and for each part of the start
//                   and each stall of 1 s or more the functions that held it. Use a build with readable
//                   names: FC_PROFILE_BUILD=1 node waterfront/build.mjs --public-release <dir>
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

/** The value at rank ceil(p n) of the sorted values (nearest rank), or null for none. Pure. */
export function percentile(values, p) {
  const sorted = values.filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
  if (!sorted.length) return null;
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(p * sorted.length) - 1))];
}

/** Stalls that ended after `fromMs` and by `toMs`: [end ms, length ms] pairs in, { count, total, longest } out. Pure. */
export function stallsBetween(stalls, fromMs, toMs = Infinity) {
  const lengths = stalls.filter(([end]) => end > fromMs && end <= toMs).map(([, length]) => length);
  return { count: lengths.length, total: lengths.reduce((sum, ms) => sum + ms, 0), longest: Math.max(0, ...lengths) };
}

/**
 * The functions that held the main thread in a time window of a CPU profile (Chrome's Profiler format,
 * times in microseconds). Returns { busy, top }: ms not idle, and [ms, name] for the functions with the most
 * time on the stack (a function counts once per sample, so callers come before what they call). Pure.
 */
export function heldBy(profile, fromUs, toUs, count = 14) {
  const nodes = new Map(profile.nodes.map((n) => [n.id, n]));
  const parent = new Map();
  for (const n of profile.nodes) for (const c of n.children ?? []) parent.set(c, n.id);
  const held = new Map();
  let busy = 0, t = profile.startTime;
  for (let i = 0; i < profile.samples.length; i++) {
    t += profile.timeDeltas[i] ?? 0;
    // (the part of this sample's time that is inside the window: a sample can begin before it or end after it)
    const dt = Math.max(0, Math.min(t + (profile.timeDeltas[i + 1] ?? 0), toUs) - Math.max(t, fromUs)) / 1000;
    if (dt <= 0) continue;
    const leaf = nodes.get(profile.samples[i]);
    if (!leaf || leaf.callFrame.functionName === '(idle)') continue;
    busy += dt;
    const seen = new Set();
    for (let id = leaf.id; id !== undefined; id = parent.get(id)) {
      const f = nodes.get(id).callFrame;
      const name = f.functionName || '(anonymous ' + f.url.split('/').pop().split('-')[0] + ':' + f.lineNumber + ')';
      if (name === '(root)' || seen.has(name)) continue;
      seen.add(name);
      held.set(name, (held.get(name) ?? 0) + dt);
    }
  }
  const top = [...held].sort((a, b) => b[1] - a[1]).slice(0, count).map(([name, ms]) => [Math.round(ms), name]);
  return { busy: Math.round(busy), top };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) await main();

async function main() {
  const args = process.argv.slice(2);
  const opt = (n, d) => { const i = args.indexOf('--' + n); return i >= 0 ? args[i + 1] : d; };
  const flag = (n) => args.includes('--' + n);
  const dist = opt('dist');
  if (!dist) { console.error('need --dist <build dir>'); process.exit(2); }
  const runs = Number(opt('runs', 5)), settle = Number(opt('settle', 60)), mbps = Number(opt('mbps', 0));
  const repo = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../..');
  const { chromium } = createRequire(path.join(repo, 'package.json'))('@playwright/test');

  // A static host like the public one: text, models and packs with gzip, the rest as it is.
  const COMPRESS = /\.(html|js|mjs|css|json|map|svg|txt|glb|bin)$/;
  const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
    '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.glb': 'model/gltf-binary', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.wasm': 'application/wasm' };
  const root = path.resolve(dist);
  const gzipped = new Map();
  const server = http.createServer((req, res) => {
    let file = path.join(root, decodeURIComponent(new URL(req.url, 'http://x').pathname));
    if (file !== root && !file.startsWith(root + path.sep)) { res.writeHead(403).end(); return; }
    try { if (fs.statSync(file).isDirectory()) file = path.join(file, 'index.html'); } catch { res.writeHead(404).end(); return; }
    let body;
    try { body = fs.readFileSync(file); } catch { res.writeHead(404).end(); return; }
    const headers = { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-store', 'accept-ranges': 'bytes' };
    if (COMPRESS.test(file) && /\bgzip\b/.test(req.headers['accept-encoding'] ?? '')) {
      if (!gzipped.has(file)) gzipped.set(file, zlib.gzipSync(body, { level: 6 }));
      body = gzipped.get(file);
      headers['content-encoding'] = 'gzip';
    }
    const range = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range ?? '');
    if (range && !headers['content-encoding']) {
      const from = Number(range[1]), to = Math.min(body.length - 1, range[2] ? Number(range[2]) : body.length - 1);
      headers['content-range'] = `bytes ${from}-${to}/${body.length}`;
      body = body.subarray(from, to + 1);
      headers['content-length'] = body.length;
      res.writeHead(206, headers).end(body);
      return;
    }
    headers['content-length'] = body.length;
    res.writeHead(200, headers).end(body);
  });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  const url = `http://127.0.0.1:${server.address().port}/${opt('query') ? '?' + opt('query') : ''}`;

  const results = [];
  for (let run = 1; run <= runs + (flag('profile') ? 1 : 0); run++) {
    const profiled = run > runs;
    const browser = await chromium.launch(flag('chrome')
      ? { channel: 'chrome', headless: !flag('headed'), args: ['--mute-audio'] }
      : { executablePath: process.env.CHROMIUM_PATH || undefined, headless: !flag('headed'), args: ['--mute-audio', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
    try {
      const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
      page.setDefaultTimeout(300_000);
      if (mbps) {
        const cdp = await page.context().newCDPSession(page);
        await cdp.send('Network.enable');
        await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 40, downloadThroughput: mbps * 125000, uploadThroughput: 125000 });
      }
      let profiler = null;
      if (profiled) {
        profiler = await page.context().newCDPSession(page);
        await profiler.send('Profiler.enable');
        await profiler.send('Profiler.setSamplingInterval', { interval: 500 });
        await profiler.send('Profiler.start');
      }
      await page.goto(url, { waitUntil: 'commit' });
      // A web visit waits at the platform choice: press Play Online at once.
      const way = await (await page.waitForFunction(() => (document.querySelector('#intro.choosing #early-race') ? 'choose'
        : !document.getElementById('play-assets') && document.readyState !== 'loading' ? 'direct' : null), null, { timeout: 120_000 })).jsonValue();
      if (way === 'choose') await page.evaluate(() => document.querySelector('#intro.choosing #early-race').click());
      await page.waitForFunction(() => window.__fcLoad?.info().playable);
      if (settle) await page.waitForFunction(() => window.__fcLoad.info().settled, null, { timeout: settle * 1000 }).catch(() => {});
      const got = await page.evaluate(() => {
        const info = window.__fcLoad.info();
        const canvas = document.createElement('canvas').getContext('webgl2');
        const names = canvas?.getExtension('WEBGL_debug_renderer_info');
        return { info, gate: window.__airPerf?.info().shaderGate ?? null,
          gpu: names ? canvas.getParameter(names.UNMASKED_RENDERER_WEBGL) : null, parallel: Boolean(canvas?.getExtension('KHR_parallel_shader_compile')) };
      });
      const { playable, settled, detail } = got.info;
      if (profiled) {
        // The profile's clock and the page's clock: both read at the stop.
        const pageNow = await page.evaluate(() => performance.now());
        const { profile } = await profiler.send('Profiler.stop');
        const us = (pageMs) => profile.endTime - (pageNow - pageMs) * 1000;
        const show = (title, fromMs, toMs) => {
          const { busy, top } = heldBy(profile, us(fromMs), us(toMs), 28);
          console.log(`\n${title}: ${Math.round(fromMs)} to ${Math.round(toMs)} ms, main thread busy ${busy} ms`);
          for (const [ms, name] of top) console.log(`  ${String(ms).padStart(6)}  ${name}`);
        };
        console.log('\nprofiled load: marks ' + detail.marks.map((m) => m.join(':')).join(' ') + `, playable ${playable.playableMs}, settled ${settled?.settledMs ?? 'no'}`);
        let last = ['page', 0];
        for (const mark of detail.marks.filter(([name]) => ['start', 'world', 'streets', 'city', 'built'].includes(name))) { show(`${last[0]} to ${mark[0]}`, last[1], mark[1]); last = mark; }
        show('built to playable', last[1], playable.playableMs);
        for (const [end, length] of detail.stalls.filter(([end, length]) => end > playable.playableMs + 50 && length >= 1000)) show(`stall of ${length} ms`, end - length, end);
        if (opt('json')) fs.writeFileSync(opt('json').replace(/\.json$/, '') + '.cpuprofile', JSON.stringify(profile));
        continue;
      }
      const after = stallsBetween(detail.stalls, playable.playableMs, settled?.settledMs);
      results.push({ run, gpu: got.gpu, parallel: got.parallel, quality: playable.quality,
        paint: playable.firstPaintMs, play: playable.cityLoadMs, playable: playable.playableMs, blocked: playable.blockedMs, shader: playable.shaderMs, programs: playable.programs,
        settled: settled?.settledMs ?? null, megabytes: (settled ?? playable).transferMB, stalls: after.count, stallMs: after.total, longestStall: after.longest,
        early: got.gate?.early ?? null, marks: detail.marks, stallList: detail.stalls });
      const r = results.at(-1);
      console.log(`run ${run}: paint ${r.paint} ms, play ${r.play} ms (blocked ${r.blocked}, shader ${r.shader}, ${r.programs} programs), settled ${r.settled ?? 'not in ' + settle + ' s'}` +
        `, after the frame ${r.stalls} stalls ${r.stallMs} ms (longest ${r.longestStall})`);
    } finally { await browser.close(); }
  }
  server.close();

  if (!results.length) return;
  const row = (name, key) => `${name.padEnd(22)} median ${String(percentile(results.map((r) => r[key]), 0.5)).padStart(7)}   95th ${String(percentile(results.map((r) => r[key]), 0.95)).padStart(7)}`;
  console.log(`\n${runs} cold loads of ${dist}${opt('query') ? ' ?' + opt('query') : ''}${mbps ? ' at ' + mbps + ' Mbit/s' : ''}`);
  console.log(`GPU: ${results[0]?.gpu} (background shader compile: ${results[0]?.parallel ? 'yes' : 'no'}), quality ${results[0]?.quality}`);
  console.log(row('first paint, ms', 'paint'));
  console.log(row('Play to playable, ms', 'play'));
  console.log(row('  main thread busy', 'blocked'));
  console.log(row('  waiting on shaders', 'shader'));
  // Runs that did not settle in time have no settled time: the row covers only the others, and says so.
  const settledRuns = results.filter((r) => r.settled != null).length;
  if (settle) console.log(row('settled, ms', 'settled') + (settledRuns < results.length ? `   INCOMPLETE: ${settledRuns} of ${results.length} runs settled in ${settle} s` : ''));
  console.log(row('stall time after, ms', 'stallMs'));
  console.log(row('longest stall after', 'longestStall'));
  if (opt('json')) fs.writeFileSync(opt('json'), JSON.stringify({ dist, query: opt('query') ?? '', mbps, settle, settledRuns: settle ? settledRuns : null, runs: results }, null, 1));
}
