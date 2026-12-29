#!/usr/bin/env node
// What the start of the waterfront game downloads before its first frame, and when. Loads a build
// cold (no cache) in Chromium, optionally at a limited speed, and prints:
//   - the time of each start-up mark (waterfront/load-time/timings.js) and of the first frame
//   - on a build with the platform choice (menu-starts/online.js): what came before Play Online,
//     which it presses as soon as it can, and the time from it to the first frame
//   - bytes on the wire of the files that were in before the 'world' mark, before the 'city' mark and
//     before the first frame (body.city-ready), and of the files that came in after it. A file counts
//     whole in the part where its download ended (a large file still arriving at a mark counts after it).
//   - the largest files of each part
// Downloads made by the page's workers count too, marked "(worker)". The page's DevTools session does
// not see them, so they come from Playwright's network events. A dedicated worker shares the page's
// limited line (checked 2026-12-15: a worker's 4.38 MB took 5.8 s at 12 Mbit/s).
// Self-contained: its own static server compresses like the public host (js, css, json, html,
// glb, bin, svg and txt with gzip; pictures and audio as they are), so it measures any build or
// checkout, also one without the loading bar.
//
// Usage:
//   pnpm build:waterfront /tmp/fog-city-site
//   node scripts/qa/waterfront/start-bytes.mjs --dist /tmp/fog-city-site --mbps 12
// Options:
//   --dist <dir>    the build to serve (required)
//   --mbps <n>      download speed with 40 ms latency (default: no limit). 12 is the goal's link.
//   --line <n>      the same speed on this script's server instead of the browser's DevTools throttle
//                   (qa/waterfront/line.mjs): use it with --chrome, which does not throttle workers
//   --phone         390 x 844 with touch
//   --query <q>     extra URL parameters
//   --after <s>     seconds to keep recording after the first frame (default 8)
//   --top <n>       files to list per part (default 12)
//   --chrome        installed Google Chrome with its real GPU (default: Playwright's Chromium with
//                   software WebGL; CHROMIUM_PATH names another binary)
//   --json <file>   also write every file with its part, start, end and bytes
//   --repo <dir>    the checkout whose node_modules has Playwright (default: this script's repo)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { createRequire } from 'node:module';
import { createLine } from './line.mjs';

const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf('--' + n); return i >= 0 ? args[i + 1] : d; };
const flag = (n) => args.includes('--' + n);
const dist = opt('dist');
if (!dist) { console.error('need --dist <build dir>'); process.exit(2); }
const mbps = Number(opt('mbps', 0)), after = Number(opt('after', 8)), top = Number(opt('top', 12));
const lineMbps = Number(opt('line', 0));
if (mbps > 0 && lineMbps > 0) { console.error('use --mbps or --line, not both'); process.exit(2); }
const line = lineMbps > 0 ? createLine({ mbps: lineMbps }) : null;
const answer = (res, status, headers, body) => (line ? line.send(res, status, headers, body) : res.writeHead(status, headers).end(body));
const repo = path.resolve(opt('repo', path.join(path.dirname(new URL(import.meta.url).pathname), '../../..')));
const { chromium } = createRequire(path.join(repo, 'package.json'))('@playwright/test');

// ---------------------------------------------------------------- a static host like the public one
const COMPRESS = /\.(html|js|mjs|css|json|map|svg|txt|glb|bin)$/;
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.ktx2': 'image/ktx2', '.hdr': 'application/octet-stream',
  '.glb': 'model/gltf-binary', '.bin': 'application/octet-stream', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.wasm': 'application/wasm' };
const root = path.resolve(dist);
const gzipped = new Map();
const server = http.createServer((req, res) => {
  let file = path.join(root, decodeURIComponent(new URL(req.url, 'http://x').pathname));
  if (file !== root && !file.startsWith(root + path.sep)) { res.writeHead(403).end(); return; }
  try { if (fs.statSync(file).isDirectory()) file = path.join(file, 'index.html'); } catch { res.writeHead(404).end(); return; }
  let body;
  try { body = fs.readFileSync(file); } catch { res.writeHead(404).end(); return; }
  const headers = { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-store' };
  if (COMPRESS.test(file) && /\bgzip\b/.test(req.headers['accept-encoding'] ?? '')) {
    if (!gzipped.has(file)) gzipped.set(file, zlib.gzipSync(body, { level: 6 }));
    body = gzipped.get(file);
    headers['content-encoding'] = 'gzip';
  }
  // A file sent as it is answers a range request, as the host does (the radio asks for its first 32 s so).
  const range = !headers['content-encoding'] && /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? '');
  if (range && (range[1] || range[2])) {
    const size = body.length, start = range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2]));
    const end = range[1] && range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
    if (start > end) { res.writeHead(416, { 'content-range': `bytes */${size}` }).end(); return; }
    answer(res, 206, { ...headers, 'accept-ranges': 'bytes', 'content-range': `bytes ${start}-${end}/${size}`, 'content-length': end - start + 1 }, body.subarray(start, end + 1));
    return;
  }
  headers['content-length'] = body.length;
  answer(res, 200, headers, body);
});
await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
const base = `http://127.0.0.1:${server.address().port}/`;

// ---------------------------------------------------------------- one cold load
const browser = await chromium.launch(flag('chrome')
  ? { channel: 'chrome', headless: true, args: ['--mute-audio'] }
  : { executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--mute-audio', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const context = await browser.newContext(flag('phone') ? { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true } : { viewport: { width: 1280, height: 720 } });
await context.addInitScript(() => {
  performance.setResourceTimingBufferSize(20000);
  const stamp = () => { if (!window.__startBytesFrame && document.body?.classList.contains('city-ready')) window.__startBytesFrame = performance.now(); };
  new MutationObserver(stamp).observe(document, { subtree: true, attributes: true, attributeFilter: ['class'] });
});
const page = await context.newPage();
page.setDefaultTimeout(300_000);
const errors = [];
page.on('pageerror', (e) => errors.push(String(e).slice(0, 300)));
const cdp = await context.newCDPSession(page);
await cdp.send('Network.enable');
await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
if (mbps > 0) await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 40, downloadThroughput: mbps * 125_000, uploadThroughput: 800_000 });
// Bytes on the wire per request, from the network itself (resource timings miss some, and give 0 for failures).
const wire = new Map(); // requestId -> { url, start, end, bytes }
let t0 = null;
cdp.on('Network.requestWillBeSent', (e) => { t0 ??= e.timestamp; wire.set(e.requestId, { url: e.request.url, start: e.timestamp, end: null, bytes: 0 }); });
cdp.on('Network.loadingFinished', (e) => { const r = wire.get(e.requestId); if (r) { r.end = e.timestamp; r.bytes = e.encodedDataLength; } });
cdp.on('Network.loadingFailed', (e) => { const r = wire.get(e.requestId); if (r) { r.end = e.timestamp; r.failed = true; } });
// Playwright reports the page's requests and its workers' requests. The report keeps those that the
// page's session did not see. (times: wall clock, in ms)
const fromPlaywright = [], sizing = [];
const keep = (request, failed) => {
  let timing = null;
  try { timing = request.timing(); } catch {}
  const entry = { url: request.url(), start: timing?.startTime ?? null, took: timing && timing.responseEnd >= 0 ? timing.responseEnd : null, seenAt: Date.now(), bytes: 0, failed };
  fromPlaywright.push(entry);
  if (!failed) sizing.push(request.sizes().then((z) => { entry.bytes = z.responseBodySize + z.responseHeadersSize; }, () => {}));
};
page.on('requestfinished', (request) => keep(request, false));
page.on('requestfailed', (request) => keep(request, true));
await page.goto(base + (opt('query') ? '?' + opt('query') : ''), { waitUntil: 'commit' });
// A web visit waits at the platform choice: press Play Online at once. (a direct start, or a build
// before the choice, asks for the city as the page opens)
const way = await (await page.waitForFunction(() => (document.querySelector('#intro.choosing #early-race') ? 'choose'
  : !document.getElementById('play-assets') && document.readyState !== 'loading' ? 'direct' : null), null, { timeout: 120_000 })).jsonValue();
if (way === 'choose') await page.evaluate(() => { window.__startBytesPlay = performance.now(); document.querySelector('#intro.choosing #early-race').click(); });
await page.waitForFunction(() => window.__startBytesFrame);
await page.waitForTimeout(after * 1000);
const got = await page.evaluate(() => ({
  frame: window.__startBytesFrame, origin: performance.timeOrigin, play: window.__startBytesPlay ?? null,
  marks: window.__fcLoad?.info().detail.marks ?? [],
}));
await Promise.allSettled(sizing);
await browser.close();
server.close();

// ---------------------------------------------------------------- the report
// Network timestamps are monotonic seconds; the page's clock starts at navigation. Align them on the
// main document's request, which starts at about the page's time 0.
const doc = [...wire.values()].find((r) => r.url === base || r.url.startsWith(base + '?'));
const shift = doc ? doc.start : t0;
const ms = (s) => (s - shift) * 1000;
const marks = Object.fromEntries(got.marks.map(([name, at]) => [name, at]));
const frame = got.frame;
const play = got.play;
const parts = [...(play !== null ? [['before Play Online', play]] : []),
  ['before world', marks.world ?? frame], ['world to city', marks.city ?? frame], ['city to first frame', frame], ['after the first frame', Infinity]];
const files = [...wire.values()].filter((r) => r.end !== null && r.url.startsWith(base)).map((r) => {
  const end = ms(r.end);
  const part = parts.findIndex(([, until]) => end <= until);
  return { file: r.url.slice(base.length).split('?')[0] || 'index.html', start: Math.round(ms(r.start)), end: Math.round(end), bytes: r.bytes, part, failed: Boolean(r.failed) };
});
// The requests that only Playwright saw: the workers' (on the page's clock).
const unmatched = new Map();
for (const r of wire.values()) unmatched.set(r.url, (unmatched.get(r.url) ?? 0) + 1);
for (const r of fromPlaywright) {
  const left = unmatched.get(r.url) ?? 0;
  if (left > 0) { unmatched.set(r.url, left - 1); continue; }
  if (!r.url.startsWith(base) || r.start === null) continue;
  const start = r.start - got.origin, end = r.took !== null ? start + r.took : r.seenAt - got.origin;
  files.push({ file: r.url.slice(base.length).split('?')[0], start: Math.round(start), end: Math.round(end), bytes: r.bytes, part: parts.findIndex(([, until]) => end <= until), failed: r.failed, worker: true });
}
const mb = (b) => (b / 1e6).toFixed(2) + ' MB';
const s = (t) => (t / 1000).toFixed(2) + ' s';
console.log(`first frame ${s(frame)}${play !== null ? ` (${s(frame - play)} after Play Online, pressed at ${s(play)})` : ''}${mbps ? ` at ${mbps} Mbit/s` : lineMbps ? ` at ${lineMbps} Mbit/s (server line)` : ''}; marks: ${got.marks.map(([n, at]) => `${n} ${s(at)}`).join(', ') || 'none (no load marks in this build)'}`);
console.log('(a file counts whole in the part where its download ended)');
let running = 0, sincePlay = 0;
const last = parts.length - 1; // (the part after the first frame)
for (let i = 0; i < parts.length; i++) {
  const list = files.filter((f) => f.part === i).sort((a, b) => b.bytes - a.bytes);
  const bytes = list.reduce((a, f) => a + f.bytes, 0);
  if (i < last) { running += bytes; if (play === null || i > 0) sincePlay += bytes; }
  console.log(`\n${parts[i][0]}: ${mb(bytes)} in ${list.length} files${i < last ? ` (${mb(running)} so far)` : ` (recorded for ${after} s)`}`);
  for (const f of list.slice(0, top)) console.log(`  ${mb(f.bytes).padStart(9)}  ${s(f.start).padStart(8)} to ${s(f.end).padStart(8)}  ${f.file}${f.worker ? ' (worker)' : ''}${f.failed ? ' (failed)' : ''}`);
}
console.log(`\nbefore the first frame: ${mb(running)}${play !== null ? ` (after Play Online: ${mb(sincePlay)})` : ''}`);
if (errors.length) console.log('page errors:\n  ' + errors.join('\n  '));
if (opt('json')) fs.writeFileSync(opt('json'), JSON.stringify({ mbps, line: lineMbps || null, frame, play, marks: got.marks, files, errors }, null, 1));
process.exit(errors.length ? 1 : 0);
