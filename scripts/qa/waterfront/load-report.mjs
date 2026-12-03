#!/usr/bin/env node
// Load report for the waterfront game: prints the three numbers every build reports.
//
//   MB to start          bytes the browser downloaded (on the wire) from navigation until the start
//                        menu is playable (body.city-ready: the first frame of the city is drawn and
//                        the Drive button is enabled). A fresh visitor: empty cache.
//   seconds to playable  navigation start to that moment.
//   fps on Low           frames per second while driving with ?quality=low, measured for 6 s after
//                        a 3 s warm-up, at 1280 x 720.
//
// Usage (from the checkout root):
//   node scripts/qa/waterfront/load-report.mjs --dist dist-waterfront          # serve a built copy here (local network)
//   node scripts/qa/waterfront/load-report.mjs --url http://127.0.0.1:5173/waterfront/   # a running server (dev or other)
// Options:
//   --port <n>        port for --dist (default 5129)
//   --query <q>       extra URL parameters (for example loadGate=0)
//   --view <name>     start view (default ferry: the same start every run)
//   --runs <n>        cold loads to time (default 2; the report gives the median)
//   --no-fps          skip the Low fps run
//   --fps-quality <q> measure fps at another level (low|medium|high; default low)
//   --top <n>         list the n largest downloads before playable (default 12)
//   --json <file>     also write the full report as JSON
//   --no-gzip         serve --dist without gzip (default: gzip on text and precompressed .gz siblings, as a web host does)
//   --no-settle       stop at playable (default: add perf=1 for the __waterfront hook and also wait until the city loader settles: the spawn landmark (the
//                     Ferry Building at the Ferry start) and the landmarks and far skyline are in, as
//                     __waterfront.info().cityLoad.settled says; the report gives MB and seconds to that too)
//   --landmark <re>   the model whose arrival is timed (default ferry-building)
// The network is this Mac's loopback: no throttling. Timing is valid only at a load average under 6:
// the report prints the load next to the numbers. System Chrome, headless, muted.
import { serveDir } from '../../serve-waterfront.mjs';
import { createRequire } from 'node:module';
import { loadavg } from 'node:os';
import path from 'node:path';
import { writeFileSync } from 'node:fs';

const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf('--' + n); return i >= 0 ? args[i + 1] : d; };
const flag = (n) => args.includes('--' + n);
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../../..');
const { chromium } = createRequire(path.join(ROOT, 'package.json'))('@playwright/test');

const viewName = opt('view', 'ferry');
let server = null, base = opt('url');
if (opt('dist')) {
  const dir = path.resolve(opt('dist'));
  const port = Number(opt('port', 5129));
  server = await serveDir(dir, port, { gzip: !flag('no-gzip') });
  base = `http://127.0.0.1:${port}/`;
}
if (!base) { console.error('need --dist <dir> or --url <url>'); process.exit(2); }
const extra = opt('query', '');
const withQuery = (q) => base + (base.includes('?') ? '&' : '?') + q + (extra ? '&' + extra : '');

const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--mute-audio', '--autoplay-policy=user-gesture-required'] });

/** One cold load: bytes on the wire and time until playable, the requests, the largest downloads. */
async function coldLoad(query) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  // The page notes the moment it became playable itself (a slow page answers a poll late: the
  // bytes and seconds are cut at that moment, not at the poll).
  await context.addInitScript(() => {
    const mark = () => {
      if (window.__playable || !document.body?.classList.contains('city-ready')) return;
      window.__playable = { ms: performance.now(), wall: performance.timeOrigin + performance.now(),
        gate: window.__loadGate ? { ...window.__loadGate.stats(), stalled: window.__loadGate.stalled() } : null };
    };
    new MutationObserver(mark).observe(document, { subtree: true, attributes: true, attributeFilter: ['class'] });
  });
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
  const urls = new Map(), chunks = []; // chunks: [monotonic seconds, requestId, bytes]
  const seen = new Map();
  let wallOffset = null, scripts = 0;
  const started = [];
  cdp.on('Network.requestWillBeSent', (e) => {
    if (wallOffset === null) wallOffset = e.wallTime - e.timestamp;
    urls.set(e.requestId, e.request.url); started.push([e.timestamp, e.request.url]);
  });
  cdp.on('Network.dataReceived', (e) => { chunks.push([e.timestamp, e.requestId, e.encodedDataLength]); seen.set(e.requestId, (seen.get(e.requestId) ?? 0) + e.encodedDataLength); });
  cdp.on('Network.loadingFinished', (e) => {
    // Headers and small bodies arrive without dataReceived chunks; loadingFinished carries the total.
    const rest = e.encodedDataLength - (seen.get(e.requestId) ?? 0);
    if (rest > 0) chunks.push([e.timestamp, e.requestId, rest]);
  });
  const errors = [], missing = [];
  cdp.on('Network.responseReceived', (e) => { if (e.response.status >= 400) missing.push(`${e.response.status} ${e.response.url.replace(/^https?:\/\/[^/]+\//, '')}`.slice(0, 120)); });
  page.on('pageerror', (e) => errors.push(String(e.message).slice(0, 200)));
  await page.goto(withQuery(query), { waitUntil: 'commit', timeout: 120000 });
  let ok = true;
  try {
    await page.waitForFunction(() => Boolean(window.__playable), null, { timeout: Number(opt('timeout', 120)) * 1000, polling: 200 });
  } catch { ok = false; }
  const status = ok ? null : await page.evaluate(() => document.querySelector('#load-status')?.textContent).catch(() => null);
  const mark = ok ? await page.evaluate(() => window.__playable) : null;
  // Settled: the city loader is done (spawn landmarks, later landmarks, far skyline): what a visitor waits for to see
  // the Ferry Building and the skyline, not only a playable menu.
  let settled = null;
  if (ok && !flag('no-settle')) {
    settled = await page.waitForFunction(() => {
      const c = window.__waterfront?.info?.().cityLoad;
      return c?.settled ? { ms: performance.now(), wall: performance.timeOrigin + performance.now() } : false;
    }, null, { timeout: Number(opt('timeout', 120)) * 1000, polling: 250 }).then((h) => h.jsonValue()).catch(() => null);
  }
  const gate = mark?.gate ?? await page.evaluate(() => window.__loadGate ? { ...window.__loadGate.stats(), stalled: window.__loadGate.stalled(), heldKeys: window.__loadGate.held().map((h) => h.key) } : null).catch(() => null);
  await page.waitForTimeout(300);
  await context.close();
  const cut = mark ? mark.wall / 1000 - wallOffset : Infinity; // the playable moment on the network clock
  const settleCut = settled ? settled.wall / 1000 - wallOffset : null;
  const landmarkRe = new RegExp(opt('landmark', 'ferry-building'));
  let landmarkDone = null, settledBytes = 0;
  for (const [t, id, n] of chunks) if (settleCut !== null && t <= settleCut) settledBytes += n;
  for (const [t, id] of chunks) if (landmarkRe.test(urls.get(id) ?? '') && /\.glb(\?|$)/.test(urls.get(id))) landmarkDone = Math.max(landmarkDone ?? 0, t);
  const navStart = started.length ? started[0][0] : 0;
  const perUrl = new Map();
  let bytes = 0;
  for (const [t, id, n] of chunks) {
    if (t > cut) continue;
    bytes += n;
    const u = urls.get(id) ?? '?';
    perUrl.set(u, (perUrl.get(u) ?? 0) + n);
  }
  const before = started.filter(([t]) => t <= cut);
  scripts = before.filter(([, u]) => /\.(m?js|ts)(\?|$)/.test(u)).length;
  const top = [...perUrl.entries()].sort((a, b) => b[1] - a[1]).slice(0, Number(opt('top', 12)))
    .map(([u, b]) => [Number((b / 1e6).toFixed(2)), u.replace(base, '').replace(/^https?:\/\/[^/]+\//, '').slice(0, 90)]);
  return { ok, seconds: mark ? Number((mark.ms / 1000).toFixed(2)) : null, mb: Number((bytes / 1e6).toFixed(1)),
    settledSeconds: settled ? Number((settled.ms / 1000).toFixed(2)) : null, settledMb: settled ? Number((settledBytes / 1e6).toFixed(1)) : null,
    landmarkSeconds: landmarkDone === null ? null : Number((landmarkDone - navStart).toFixed(2)), requests: before.length, scripts, top, errors: errors.slice(0, 5), missing: missing.slice(0, 20), gate, status };
}

/** fps while driving at the given quality (warm cache: this is about frames, not loading). */
async function fpsRun(quality) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const page = await context.newPage();
  await page.goto(withQuery(`view=${viewName}&quality=${quality}&mute=1`), { waitUntil: 'commit', timeout: 120000 });
  await page.waitForFunction(() => document.body?.classList.contains('city-ready'), null, { timeout: 120000, polling: 100 });
  await page.evaluate(() => document.getElementById('drive').click());
  await page.waitForFunction(() => document.body.classList.contains('playing'), null, { timeout: 60000 });
  await page.locator('#world').focus().catch(() => {});
  await page.keyboard.down('KeyW');
  await page.waitForTimeout(3000);
  const fps = await page.evaluate(() => new Promise((res) => {
    let frames = 0; const s = performance.now(); const times = [];
    let last = s;
    const step = (t) => { frames++; times.push(t - last); last = t; if (t - s < 6000) requestAnimationFrame(step); else { times.sort((a, b) => a - b); res({ fps: frames / ((t - s) / 1000), p95ms: times[Math.floor(times.length * 0.95)] }); } };
    requestAnimationFrame(step);
  }));
  await page.keyboard.up('KeyW');
  await context.close();
  return { fps: Number(fps.fps.toFixed(1)), p95ms: Number(fps.p95ms.toFixed(1)) };
}

const loadBefore = loadavg()[0];
const runs = [];
try {
  for (let i = 0; i < Number(opt('runs', 2)); i++) runs.push(await coldLoad(`view=${viewName}&mute=1${flag('no-settle') ? '' : '&perf=1'}`)); // perf: the __waterfront hook
  const sorted = [...runs].filter((r) => r.ok).sort((a, b) => a.seconds - b.seconds);
  const median = sorted[Math.floor((sorted.length - 1) / 2)] ?? runs[0];
  console.log(`cold load: ${median.mb} MB, ${median.seconds} s to playable, ${median.requests} requests (load ${loadavg()[0].toFixed(1)})`);
  if (!flag('no-settle')) console.log(`settled: ${median.settledMb ?? '-'} MB, ${median.settledSeconds ?? 'not settled'} s; ${opt('landmark', 'ferry-building')} model in at ${median.landmarkSeconds ?? '-'} s`);
  let low = null;
  if (!flag('no-fps')) low = await fpsRun(opt('fps-quality', 'low')).catch((e) => ({ fps: null, p95ms: null, error: String(e.message).split('\n')[0] }));
  if (low?.error) console.log('fps run failed:', low.error);
  const loadAfter = loadavg()[0];
  const report = {
    target: base, view: viewName, network: 'local (loopback, no throttling)' + (server ? (flag('no-gzip') ? ', no gzip' : ', brotli or gzip (precompressed .br/.gz siblings, text on the fly), like a web host') : ''),
    load: [Number(loadBefore.toFixed(2)), Number(loadAfter.toFixed(2))],
    mbToStart: median.mb, secondsToPlayable: median.seconds, fpsLow: low?.fps ?? null, fpsLowP95ms: low?.p95ms ?? null, fpsQuality: opt('fps-quality', 'low'),
    secondsToSettled: median.settledSeconds, mbToSettled: median.settledMb, landmarkSeconds: median.landmarkSeconds,
    requestsToStart: median.requests, scriptRequests: median.scripts, runs, top: median.top,
  };
  console.log(`MB to start: ${report.mbToStart}  seconds to playable: ${report.secondsToPlayable}  fps on ${report.fpsQuality === 'low' ? 'Low' : report.fpsQuality}: ${report.fpsLow ?? 'not run'}   (load ${report.load.join(' -> ')}; ${report.network}; ${report.requestsToStart} requests)`);
  for (const [mb, u] of report.top) console.log(`  ${String(mb).padStart(7)} MB  ${u}`);
  if (runs.some((r) => r.errors.length)) console.log('page errors:', runs.flatMap((r) => r.errors).slice(0, 5));
  if (runs.some((r) => r.missing.length)) console.log('missing:', [...new Set(runs.flatMap((r) => r.missing))].slice(0, 12));
  if (median.gate) console.log('load gate at playable:', JSON.stringify(median.gate));
  if (median.status) console.log('not playable; status:', median.status);
  if (median.gate?.stalled?.length) console.log(`LOAD GATE STALLED: the start waited on ${median.gate.stalled.length} held files; list them under "start" in waterfront/load-time/policy.json`);
  if (opt('json')) writeFileSync(opt('json'), JSON.stringify(report, null, 2));
} finally {
  await browser.close();
  server?.close();
}
