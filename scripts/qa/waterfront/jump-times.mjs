#!/usr/bin/env node
// How long "Jump there" on the city map takes: from the press until the car can be driven.
//
// It plays as a person does: a click on the open map picks the place, 0.7 s later a press on "Jump there". The time
// ends when the picture that covers the jump begins to go (waterfront/playground/hop.js), the moment the pedals work.
// Each place is far from the one before it. Round 1 is the first jump there, round 2 the second.
//
// Software WebGL (the default here, and the only renderer in the cloud) takes seconds to draw one frame, so there the
// drawing itself is left out and everything else runs: files, unpacking, building, uploads. The numbers that matter
// come from --chrome on a machine with a GPU.
//
// Usage:
//   node waterfront/build.mjs --public-release /tmp/fog-city-site
//   node scripts/qa/waterfront/jump-times.mjs --dist /tmp/fog-city-site --chrome --headed
// Options:
//   --dist <dir>       the build to serve, or --url <address> of a copy that runs already
//   --chrome           installed Google Chrome with its real GPU (default: Playwright's Chromium with software WebGL;
//                      CHROMIUM_PATH names another binary)
//   --headed           show the window (some GPUs give a headless page less)
//   --rounds <n>       jumps to each place (default 2)
//   --places <a,b>     only the places whose names begin so
//   --limit <s>        the longest time that passes (default 3); the script ends with 1 when a jump takes longer
//   --mbps <n>         download speed with 20 ms latency (default: no limit)
//   --early            jump as soon as the game can be driven (default: once the rest of the city is in)
//   --look <dir>       a picture of every arrival, and the cars that stand in the lane ahead
//   --json <file>      also write every jump's numbers: every file and its times, frames, what it waited for
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { chromium } from '@playwright/test';
import { serveDir } from '../../serve-waterfront.mjs';

// (plain places: a click on the pin of an activity picks the activity, and its card comes with it)
const PLACES = [
  ['Ocean Beach', -10192.5, 3826.9],
  ['Twin Peaks', -4663.4, 4571.1],
  ['Presidio', -5765.2, -416.4],
  ['Mission', -2413.1, 4105.7],
  ['Golden Gate Park', -6581.8, 2556.2],
];
const LANE = { ahead: 30, across: 1.9 }; // m: a car that stands here is in the way

const args = process.argv.slice(2);
const opt = (name, fallback = null) => { const i = args.indexOf('--' + name); return i < 0 ? fallback : args[i + 1]; };
const has = (name) => args.includes('--' + name);
const dist = opt('dist'), chrome = has('chrome'), look = opt('look'), limit = Number(opt('limit', 3)), mbps = Number(opt('mbps', 0));
if (!dist && !opt('url')) { console.error('jump-times: give --dist <build> or --url <address> (the first lines of this file say how)'); process.exit(2); }
const only = opt('places')?.split(',').map((s) => s.trim().toLowerCase());
const places = PLACES.filter(([name]) => !only || only.some((s) => name.toLowerCase().startsWith(s)));

const server = dist ? await serveDir(dist, 0) : null;
const address = new URL(server ? `http://127.0.0.1:${server.address().port}/` : opt('url'));
// (any switch starts the game at once: the release's plain address waits for a press on its first screen)
for (const [k, v] of Object.entries({ direct: '1', mute: '1', analytics: 'off', ...(look && { perf: '1', readyHold: '1' }) })) address.searchParams.set(k, v);

const browser = await chromium.launch(chrome
  ? { channel: 'chrome', headless: !has('headed') }
  : { headless: !has('headed'), ...(process.env.CHROMIUM_PATH && { executablePath: process.env.CHROMIUM_PATH }),
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String(e).slice(0, 300)));
await page.addInitScript(installMeter, { draw: chrome });
if (mbps) {
  const network = await page.context().newCDPSession(page);
  await network.send('Network.enable');
  await network.send('Network.emulateNetworkConditions', { offline: false, latency: 20, downloadThroughput: mbps * 125_000, uploadThroughput: 20 * 125_000 });
}

/** In the page: note the press, the cover and its end; without a GPU, leave the drawing out. */
function installMeter({ draw }) {
  performance.setResourceTimingBufferSize(20_000);
  const meter = (window.__jump = { marks: {}, frames: [], on: false, draw });
  if (!draw) {
    // (the page also takes the paths of a real graphics chip: the skyline that a player has, not the software one's)
    const parameter = WebGL2RenderingContext.prototype.getParameter;
    WebGL2RenderingContext.prototype.getParameter = function (k) { return k === 37446 ? 'ANGLE (Apple, ANGLE Metal Renderer: Apple M4, Unspecified Version)' : parameter.call(this, k); };
    const quiet = (owner, name) => { const real = owner[name]; owner[name] = function (...a) { if (meter.draw) return real.apply(this, a); }; };
    for (const name of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced', 'drawRangeElements', 'blitFramebuffer']) quiet(WebGL2RenderingContext.prototype, name);
    const extension = WebGL2RenderingContext.prototype.getExtension, done = new WeakSet();
    WebGL2RenderingContext.prototype.getExtension = function (name) {
      const e = extension.call(this, name);
      if (e && name === 'WEBGL_multi_draw' && !done.has(e)) { done.add(e); for (const n of ['multiDrawElementsWEBGL', 'multiDrawArraysWEBGL', 'multiDrawElementsInstancedWEBGL', 'multiDrawArraysInstancedWEBGL']) quiet(e, n); }
      return e;
    };
  }
  const mark = (name, t = performance.now()) => { meter.marks[name] ??= t; };
  addEventListener('click', (e) => { if (/Jump there/.test(e.target?.closest?.('button')?.textContent ?? '')) { meter.frames = []; meter.on = true; mark('press', e.timeStamp); } }, true);
  new MutationObserver((changes) => {
    for (const c of changes) {
      for (const n of c.removedNodes) if (n.id === 'pg-hop') { mark('gone'); meter.on = false; }
      if (c.type === 'attributes' && c.target.id === 'pg-hop' && c.target.classList.contains('out')) mark('drive');
    }
  }).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] });
  let last = 0;
  const beat = (t) => { requestAnimationFrame(beat); if (meter.on) meter.frames.push(Math.round(t - last)); last = t; };
  requestAnimationFrame(beat);
}

/** Seconds of game after the click until everything near is in and nothing is on its way (at most 90 s). */
async function settle() {
  for (let i = 0, quiet = 0; i < 180 && quiet < 4; i++) {
    await page.waitForTimeout(500);
    // (the rest of the city begins once the near street is in: load-time/start-area.mjs)
    const r = await page.evaluate(() => (window.__fcStartArea?.info().pending ? null : window.__airPerf?.info().ready ?? null));
    quiet = r?.cityReady && r.near?.skyline && r.tiles?.pending === 0 && !r.far?.queued && !r.far?.loading ? quiet + 1 : 0;
  }
}

/** The cars in the lane ahead, and a picture (`?perf=1` only). */
async function lookAhead(file) {
  const ahead = await page.evaluate(({ ahead: far, across }) => {
    const w = window.__waterfront, { x, z, heading } = w.info().car, fx = Math.sin(heading), fz = -Math.cos(heading), near = w.vehiclesNear(x, z, 60), out = [];
    for (const kind of ['parked', 'strays', 'traffic', 'kerb']) for (const v of near[kind]) {
      const a = (v.x - x) * fx + (v.z - z) * fz, b = (v.z - z) * fx - (v.x - x) * fz;
      if (a > -3 && a < far && Math.abs(b) < across) out.push(`${v.model} (${kind}) ${Math.round(a)} m ahead`);
    }
    return out;
  }, LANE);
  await page.evaluate(() => new Promise((ok) => { const m = window.__jump, was = m.draw; m.draw = true; let n = 0; const f = () => { if (++n < 3) requestAnimationFrame(f); else { window.__jumpWas = was; ok(); } }; requestAnimationFrame(f); }));
  await page.screenshot({ path: file, type: 'jpeg', quality: 80, timeout: 120_000 });
  await page.evaluate(() => { window.__jump.draw = window.__jumpWas; });
  return ahead;
}

async function jumpTo(name, x, z) {
  await page.evaluate((at) => { window.__jump.marks = {}; performance.clearResourceTimings(); window.__fogPlayground.showOnMap(at); }, { x, z, k: 0.6 });
  await page.waitForTimeout(400);
  const spot = await page.evaluate(([a, b]) => window.__fogPlayground.map().project(a, b), [x, z]);
  await page.mouse.click(spot.x, spot.y);
  const button = page.locator('#pg-map button', { hasText: 'Jump there' }).first();
  await button.waitFor({ state: 'visible', timeout: 15_000 });
  await page.waitForTimeout(700); // (the hand goes from the map to the button)
  await button.click({ noWaitAfter: true, timeout: 30_000 });
  await page.waitForFunction(() => window.__jump.marks.gone !== undefined, null, { timeout: 90_000, polling: 100 });
  return page.evaluate(() => {
    const { marks: m, frames } = window.__jump, files = performance.getEntriesByType('resource').filter((e) => e.startTime >= m.press && e.startTime <= m.gone);
    const MB = 1048576, sent = (e) => (e.transferSize > 0 ? e.encodedBodySize : 0) / MB;
    return { drive: m.drive - m.press, gone: m.gone - m.press, frames, files: files.length, megabytes: files.reduce((s, e) => s + sent(e), 0),
      // (every file: name, MB sent, when it was asked for and when it was in, ms after the press)
      list: files.map((e) => [e.name.split('/').pop(), +sent(e).toFixed(2), Math.round(e.startTime - m.press), Math.round(e.responseEnd - m.press)]),
      waited: (window.__airPerf?.info().ready?.log ?? []).filter(([t]) => t >= m.press).map(([t, why]) => [Math.round(t - m.press), why]) };
  });
}

let failed = 0;
const jumps = [];
try {
  await page.goto(address.href, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => { const b = document.getElementById('drive'); return b && !b.disabled && b.getClientRects().length > 0; }, null, { timeout: 300_000, polling: 500 });
  await page.evaluate(() => document.getElementById('drive').click());
  await page.waitForFunction(() => window.__waterfrontStatus?.().mode === 'driver' && window.__fogPlayground, null, { timeout: 300_000, polling: 500 });
  if (!has('early')) await settle();
  if (look) await mkdir(look, { recursive: true });
  for (let round = 1; round <= Number(opt('rounds', 2)); round++) for (const [name, x, z] of places) {
    const j = { round, name, ...(await jumpTo(name, x, z)) }, seconds = j.drive / 1000, ok = seconds <= limit;
    if (look) j.inTheWay = await lookAhead(path.join(look, `${name.replaceAll(' ', '-').toLowerCase()}-${round}.jpg`));
    jumps.push(j);
    if (!ok) failed++;
    console.log(`${ok ? 'pass' : 'FAIL'}  jump ${round} to ${name.padEnd(17)} ${seconds.toFixed(2)} s   ${j.files} files, ${j.megabytes.toFixed(1)} MB, longest frame ${Math.max(0, ...j.frames)} ms${j.inTheWay ? ', in the way: ' + (j.inTheWay.join(', ') || 'nothing') : ''}`);
    // (a large file in the middle of a slow jump shares the line with the streets: is it from there?)
    if (!ok) console.log('      largest: ' + [...j.list].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([file, mb, from, to]) => `${file} ${mb} MB, ${from} to ${to} ms`).join(' | '));
    await page.waitForTimeout(3000);
  }
} finally {
  if (opt('json')) await writeFile(opt('json'), JSON.stringify({ address: address.href, limit, mbps, jumps, errors }, null, 1));
  await browser.close();
  server?.close();
}
if (errors.length) console.log(`${errors.length} page errors, the first: ${errors[0]}`);
console.log(failed ? `${failed} of ${jumps.length} jumps took longer than ${limit} s` : `all ${jumps.length} jumps within ${limit} s`);
process.exit(failed || errors.length ? 1 : 0);
