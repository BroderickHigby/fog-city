#!/usr/bin/env node
// Time the rest of the city: the step after the first frame of a staged start, from the 'rest-asked'
// mark (main.js upgradeWorld) to 'full-world' (world.mjs upgrade). It prints, for each run:
//   marks            seconds from Play Online (from navigation on a direct start) to 'city',
//                    'rest-asked' (the first frame), 'rest-in', 'rest-tables-in', 'full-world', 'full-world-done'
//   the step         seconds from 'rest-asked' to 'full-world', the frames the page drew in it (with the
//                    median and longest gap) and the build's pauses (scheduler.yield or setTimeout 0)
//   the two files    when each worker had fetched and unpacked its file, and when the page took it
//   long tasks       in the step (Chromium only: WebKit has no long task timing)
// Without scheduler.yield (Safari) the build's pauses are setTimeout 0, and the browser draws a frame at
// nearly every pause. On a machine without a graphics chip a frame costs seconds, so there the step takes
// minutes in WebKit: 2026-12-24, cloud Chromium 21 s with scheduler.yield, 119 to 152 s with --no-yield.
//
// Usage (from the checkout root):
//   pnpm build:waterfront /tmp/fog-city-site
//   node scripts/qa/waterfront/rest-of-city.mjs --dist /tmp/fog-city-site [--webkit | --chrome]
// Options:
//   --dist <dir>        serve a built copy (compressed like the public host) | --url <url>  a running server
//   --port <n>          port for --dist (default 5133)
//   --line <n>          limit every request to n Mbit/s on the test server (qa/waterfront/line.mjs)
//   --query <q>         extra URL parameters (any but utm_, ref, mute, weather, quality ... make a direct start)
//   --runs <n>          loads, each in a new browser profile (default 1)
//   --chrome            installed Google Chrome and its real GPU | --webkit  Playwright's WebKit (Safari's engine)
//                       (default: Playwright's Chromium with software WebGL; CHROMIUM_PATH names another binary)
//   --no-yield          take scheduler.yield away, so the game pauses as it does in Safari
//   --slow-frames <ms>  from 'rest-asked' on, hold the main thread this long in every frame (a slow GPU)
//   --json <file>       also write the runs
// Exit code 1: a run did not reach 'full-world-done' in 10 minutes.
import { serveDir } from '../../serve-waterfront.mjs';
import { createLine } from './line.mjs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { writeFileSync } from 'node:fs';

const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf('--' + n); return i >= 0 ? args[i + 1] : d; };
const flag = (n) => args.includes('--' + n);
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../../..');
const { chromium, webkit } = createRequire(path.join(ROOT, 'package.json'))('@playwright/test');

let server = null, base = opt('url');
const lineMbps = Number(opt('line', 0));
if (lineMbps > 0 && !opt('dist')) { console.error('--line needs --dist'); process.exit(2); }
if (opt('dist')) {
  const port = Number(opt('port', 5133));
  server = await serveDir(path.resolve(opt('dist')), port, { compress: /\.(html|js|mjs|css|json|map|svg|txt|glb|bin)$/,
    line: lineMbps > 0 ? createLine({ mbps: lineMbps }) : null });
  base = `http://127.0.0.1:${port}/`;
}
if (!base) { console.error('need --dist <dir> or --url <url>'); process.exit(2); }
const query = opt('query', ''), runs = Number(opt('runs', 1));
const setup = { noYield: flag('no-yield'), slowMs: Number(opt('slow-frames', 0)) };
const safari = flag('webkit');
const engine = safari ? 'WebKit' : flag('chrome') ? 'Chrome' : 'Chromium (software WebGL)';
const browser = safari ? await webkit.launch() : await chromium.launch(flag('chrome')
  ? { channel: 'chrome', headless: true, args: ['--mute-audio'] }
  : { executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--mute-audio', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });

// In the page, before the game: count frames and pauses, and time the two rest-file workers. The workers'
// job is the one build.mjs writes (__fcStartPacks `late`), with the times added; the game's handler gets
// the file as before. The game's other workers stay as they are.
function probe({ noYield, slowMs }) {
  const frames = [], pauses = [], posts = [], long = [];
  window.__restOfCity = { frames, pauses, posts, long, slowFrom: null };
  if (noYield && globalThis.scheduler) try { delete Object.getPrototypeOf(globalThis.scheduler).yield; } catch {}
  if (globalThis.scheduler?.yield) {
    const pass = scheduler.yield.bind(scheduler);
    scheduler.yield = () => { pauses.push(performance.now()); return pass(); };
  }
  const timer = window.setTimeout;
  window.setTimeout = function (fn, ms, ...rest) { if (!ms) pauses.push(performance.now()); return timer.call(this, fn, ms, ...rest); };
  const marked = (name) => (window.__fcLoad?.info().detail.marks ?? []).some(([n]) => n === name);
  let checks = 0;
  const frame = (t) => {
    frames.push(t);
    if (slowMs && window.__restOfCity.slowFrom === null && ++checks % 2 === 0 && marked('rest-asked')) window.__restOfCity.slowFrom = performance.now();
    if (window.__restOfCity.slowFrom !== null) { const end = performance.now() + slowMs; while (performance.now() < end); }
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
  try { new PerformanceObserver((list) => { for (const e of list.getEntries()) long.push([e.startTime, e.duration]); }).observe({ type: 'longtask', buffered: true }); } catch {}
  const PREFIX = 'onmessage=async e=>{try{const r=await fetch(e.data[0],{priority:e.data[1]});';
  const jobs = new WeakMap(), urls = new Map();
  // (proxies, so that blobs and workers the browser makes itself still pass instanceof Blob and Worker)
  const RealBlob = window.Blob;
  window.Blob = new Proxy(RealBlob, { construct(target, made, newTarget) {
    const blob = Reflect.construct(target, made, newTarget);
    const text = Array.isArray(made[0]) && typeof made[0][0] === 'string' ? made[0][0] : '';
    if (text.startsWith(PREFIX)) jobs.set(blob, (text.match(/DecompressionStream\("(\w+)"\)/) ?? [])[1] ?? 'gzip');
    return blob;
  } });
  const makeUrl = URL.createObjectURL;
  URL.createObjectURL = (blob) => { const url = makeUrl.call(URL, blob); if (jobs.has(blob)) urls.set(url, jobs.get(blob)); return url; };
  window.Worker = new Proxy(window.Worker, { construct(target, made, newTarget) {
    const codec = typeof made[0] === 'string' ? urls.get(made[0]) : undefined;
    if (!codec) return Reflect.construct(target, made, newTarget);
    const now = 'performance.timeOrigin+performance.now()';
    const job = `onmessage=async e=>{const t0=${now};try{const r=await fetch(e.data[0],{priority:e.data[1]});if(!r.ok||!r.body)throw 0;` +
      `const t1=${now};const b=await new Response(r.body.pipeThrough(new DecompressionStream("${codec}"))).arrayBuffer();` +
      `postMessage({b,t0,t1,t2:${now},url:e.data[0]},[b])}catch{postMessage(null)}}`;
    const worker = Reflect.construct(target, [makeUrl.call(URL, new RealBlob([job], { type: 'text/javascript' })), made[1]], newTarget);
    let handler = null;
    Object.defineProperty(worker, 'onmessage', { get: () => handler, set: (fn) => {
      handler = fn;
      worker.addEventListener('message', (e) => {
        const d = e.data, origin = performance.timeOrigin;
        if (d?.b) posts.push({ file: d.url.split('/').pop(), codec, asked: d.t0 - origin, inflating: d.t1 - origin, posted: d.t2 - origin, taken: performance.now(), mb: +(d.b.byteLength / 1e6).toFixed(1) });
        fn({ data: d ? d.b : null });
      });
    } });
    return worker;
  } });
}

const all = [];
let failed = false;
const s = (ms) => (ms / 1000).toFixed(2);
for (let run = 1; run <= runs; run++) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await context.addInitScript(probe, setup);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(base + (query ? '?' + query : ''), { waitUntil: 'commit' });
  const way = await (await page.waitForFunction(() => (document.querySelector('#intro.choosing #early-race') ? 'choose'
    : !document.getElementById('play-assets') && document.readyState !== 'loading' ? 'direct' : null), null, { timeout: 120000 })).jsonValue();
  const pressed = way === 'choose' ? await page.evaluate(() => { const at = performance.now(); document.querySelector('#intro.choosing #early-race').click(); return at; }) : 0;
  // (the page is busy for long stretches in the step, and in Chromium the game's scheduler.yield runs ahead
  // of this check: it can answer late, never early)
  const done = await page.waitForFunction(() => (window.__fcLoad?.info().detail.marks ?? []).some(([n]) => n === 'full-world-done'), null, { timeout: 600000, polling: 1000 }).then(() => true, () => false);
  const got = await page.evaluate(() => ({ marks: window.__fcLoad?.info().detail.marks ?? [], ...window.__restOfCity,
    staged: window.__fcStartArea?.info().staged ?? null, codec: window.__fcOpeningCodec ?? null }));
  await context.close();
  const mark = (name) => got.marks.find(([n]) => n === name)?.[1];
  const from = mark('rest-asked'), to = mark('full-world');
  const result = { run, engine, query, ...setup, staged: got.staged, codec: got.codec, done, errors: errors.slice(0, 5),
    marks: Object.fromEntries(got.marks.filter(([n]) => /^(city|rest-asked|rest-in|rest-tables-in|full-world|full-world-done)$/.test(n)).map(([n, t]) => [n, +s(t - pressed)])),
    posts: got.posts.map((p) => ({ ...p, asked: +s(p.asked - pressed), inflating: +s(p.inflating - pressed), posted: +s(p.posted - pressed), taken: +s(p.taken - pressed) })) };
  if (from !== undefined && to !== undefined) {
    const frames = got.frames.filter((t) => t >= from && t <= to);
    const gaps = frames.slice(1).map((t, i) => t - (frames[i] ?? t)).sort((a, b) => a - b);
    const long = got.long.filter(([st]) => st >= from && st <= to);
    result.step = { seconds: +s(to - from), frames: frames.length, medianGapMs: Math.round(gaps[gaps.length >> 1] ?? 0), longestGapMs: Math.round(gaps.at(-1) ?? 0),
      pauses: got.pauses.filter((t) => t >= from && t <= to).length, longTasks: long.length, longTaskSeconds: +s(long.reduce((a, [, d]) => a + d, 0)) };
  }
  if (!done) failed = true;
  all.push(result);
  console.log(`\nrun ${run}  ${engine}${setup.noYield ? ', no scheduler.yield' : ''}${setup.slowMs ? `, frames ${setup.slowMs} ms slower from rest-asked` : ''}  ${query ? '?' + query : ''}  ${way === 'choose' ? 'Play Online' : 'direct start'}  staged ${result.staged}  codec ${result.codec}${lineMbps ? `  line ${lineMbps} Mbit/s` : ''}`);
  console.log('  marks (s):', Object.entries(result.marks).map(([n, t]) => `${n} ${t}`).join(', '));
  if (result.step) console.log(`  the step: ${result.step.seconds} s, ${result.step.frames} frames (median gap ${result.step.medianGapMs} ms, longest ${result.step.longestGapMs} ms), ${result.step.pauses} pauses` +
    (safari ? '' : `, ${result.step.longTasks} long tasks for ${result.step.longTaskSeconds} s`));
  for (const p of result.posts) console.log(`  ${p.file} (${p.codec}, ${p.mb} MB): asked ${p.asked} s, unpacking from ${p.inflating} s, posted ${p.posted} s, taken by the page ${p.taken} s`);
  if (!done) console.log('  did not reach full-world-done in 10 minutes');
  if (errors.length) console.log('  page errors:', errors.join(' | '));
}
await browser.close();
server?.close?.();
if (opt('json')) writeFileSync(opt('json'), JSON.stringify(all, null, 2));
process.exit(failed ? 1 : 0);
