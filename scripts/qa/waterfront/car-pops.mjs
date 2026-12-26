// Drives the city and lists every car that appears or vanishes in view (pop-meter.js, 2026-12-24).
//
//   node scripts/qa/waterfront/car-pops.mjs URL [--view=mission] [--mode=tour|race] [--seconds=60] [--step=0.0333] [--size=1440x900] [--dpr=2]
//        [--quality=high] [--extra=a=1&b=2] [--course="…"] [--live=1] [--chrome [--headed]] [--cpu=1] [--out=report.json]
//
// The game's clock is held and each frame gets --step seconds, so a slow machine plays the same drive as a fast one:
// 0.0167 is 60 frames a second, 0.1 a very slow computer. The draws are counted and not sent to the
// graphics chip (the picture stays black): that makes a drive with the full-size picture possible in the cloud. --live=1 leaves the clock
// and the picture alone, for a run on a real computer.
// A car behind a house or a hill does not count: the line from the eye to its roof is walked through the same
// buildings and ground the game drives on. Exit code 1 when --max=N is given and more cars than that popped.
import { chromium } from '@playwright/test';
import fs from 'node:fs';
import { prepareWorld } from '../../../waterfront/world.mjs';
import { bodyOverlap } from '../../../waterfront/traffic.mjs';
import { circleBlockedBand, meshGroundHeight } from '../../../src/sim/world.ts';

const args = Object.fromEntries(process.argv.slice(3).map((a) => { const [k, ...v] = a.replace(/^--/, '').split('='); return [k, v.join('=') || true]; }));
const seconds = Number(args.seconds ?? 60), step = Number(args.step ?? 1 / 30), mode = args.mode ?? 'tour';
const [width, height] = String(args.size ?? '1440x900').split('x').map(Number);
const url = new URL(process.argv[2]);
for (const [k, v] of Object.entries({ view: args.view ?? (mode === 'race' ? 'ferry' : 'mission'), perf: '1', readyHold: '1', weather: 'clear', quality: args.quality ?? 'high' })) url.searchParams.set(k, v);
for (const [k, v] of new URLSearchParams(String(args.extra ?? ''))) url.searchParams.set(k, v);

const browser = await chromium.launch(args.chrome ? { channel: 'chrome', headless: !args.headed } : { executablePath: process.env.FT_CHROMIUM ?? (fs.existsSync('/opt/pw-browsers/chromium') ? '/opt/pw-browsers/chromium' : undefined), args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: Number(args.dpr ?? 2) });
page.on('pageerror', (e) => console.error('page:', e.message));
if (Number(args.cpu) > 1) await (await page.context().newCDPSession(page)).send('Emulation.setCPUThrottlingRate', { rate: Number(args.cpu) });
await page.addInitScript(() => { let s = 12345; Math.random = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296); });
await page.addInitScript({ path: new URL('./pop-meter.js', import.meta.url).pathname });
if (!args.live) await page.addInitScript(() => { window.__popDry = true; });
const t0 = Date.now(), log = (...a) => console.log(((Date.now() - t0) / 1000).toFixed(0) + ' s', ...a);
await page.goto(url.href);
await page.waitForFunction(() => window.__waterfront?.info().mode === 'intro' && window.__popMeter.ready, null, { timeout: 600000 });
await page.waitForFunction(() => { const r = window.__airPerf?.info?.().ready; return !r || r.cityReady; }, null, { timeout: Number(args.wait ?? 180) * 1000 }).catch(() => log("the city was not ready in time"));
log('menu');
const button = mode === 'race' ? 'drive' : mode;
await page.waitForFunction((id) => !document.getElementById(id)?.disabled, button, { timeout: 120000 });
await page.evaluate((id) => document.getElementById(id).click(), button);
await page.waitForFunction(() => window.__waterfront.info().mode !== 'intro', null, { timeout: 300000 });
if (mode === 'race') {
  await page.evaluate(() => window.__waterfront.raceTest({ autopilot: { race: true, seed: 'field:2' } }));
  await page.waitForFunction((name) => {
    const start = document.getElementById('race-start');
    if (start.hidden || start.disabled) return false;
    start.click();
    const row = [...document.querySelectorAll('#race-courses button')].find((b) => b.textContent.includes(name));
    row?.click();
    return Boolean(row);
  }, String(args.course ?? 'Ferry Building to Marina Boulevard'), { timeout: 120000, polling: 500 });
  await page.waitForFunction(() => window.__waterfront.info().race.phase === 'racing', null, { timeout: 300000 });
}
log('drive');
const run = await page.evaluate(async ({ seconds, step, live }) => {
  const meter = window.__popMeter, game = window.__waterfront, next = () => new Promise((r) => requestAnimationFrame(r));
  if (!live) game.film({ clock: true });
  await next(); await next();
  meter.start(); // (no frame between this and the first tick: two frames in one count a moving car twice)
  let last = performance.now();
  // (all cars near the player twice a second: where two stand inside each other is worked out after the drive)
  const near = [], look = Math.max(1, Math.round(0.5 / step));
  const track = [], pace = [], end = live ? performance.now() + seconds * 1000 : Infinity;
  for (let n = 0; live ? performance.now() < end : n * step < seconds; n++) {
    if (!live) game.tick(step);
    await next();
    const now = performance.now(), dt = live ? (now - last) / 1000 : step;
    pace.push(now - last); last = now;
    meter.close(dt);
    if (n % look === 0) {
      const c = game.info().car, v = game.vehiclesNear(c.x, c.z, 200);
      near.push({ t: +meter.info().simT.toFixed(1), cars: ['parked', 'strays', 'traffic', 'kerb'].flatMap((kind) => v[kind].map((o) => [kind, o.id, o.x, o.z, o.heading, ...o.size])) });
    }
    if (n % 30 === 0) { const c = game.info().car; track.push([+meter.info().simT.toFixed(1), Math.round(c.x), Math.round(c.z), +c.speed.toFixed(1), meter.info().tracks]); }
  }
  meter.stop();
  return { near, events: meter.events, track, frames: pace.length, frameMs: pace.sort((a, b) => a - b)[pace.length >> 1], air: window.__airPerf?.info?.() };
}, { seconds, step, live: Boolean(args.live) });
await browser.close();
log('drove', run.frames, 'frames, median', Math.round(run.frameMs), 'ms');

const tiles = new URL('../../../public/tiles/sf/', import.meta.url), read = (f) => fs.readFileSync(new URL(f, tiles));
const { world } = prepareWorld(read('world.colliders.bin'), JSON.parse(read('roads.json')), JSON.parse(read('boundary.json')));
/** Can the eye see the car's roof? */
function clear([ex, ey, ez], { x, y, z }) {
  const d = Math.hypot(x - ex, z - ez), top = y + 0.7;
  for (let s = 2; s < d - 3; s += 1.5) {
    const k = s / d, px = ex + (x - ex) * k, pz = ez + (z - ez) * k, py = ey + (top - ey) * k;
    if (meshGroundHeight(world, px, pz) > py || circleBlockedBand(world, px, pz, 0.05, py, py + 0.1)) return false;
  }
  return true;
}
// (a body that is dissolving counts by what is left of it: under a tenth nobody sees it go)
const pops = run.events.filter((e) => e.share > 0.1 && clear(e.eye, e));
const groups = {};
for (const e of pops) {
  const why = e.what === 'vanish' && e.backFrames ? 'blink' : e.what, band = e.d < 50 ? '0-50' : e.d < 100 ? '50-100' : e.d < 200 ? '100-200' : e.d < 300 ? '200-300' : '300+';
  const key = `${why.padEnd(7)} ${e.kinds.join('+').padEnd(24)} ${band} m`;
  groups[key] = (groups[key] ?? 0) + 1;
}
console.log(`${pops.length} pops in ${seconds} s (${run.events.length} before the test for houses and hills); within 100 m: ${pops.filter((e) => e.d < 100).length}`);
for (const [k, n] of Object.entries(groups).sort()) console.log('  ' + String(n).padStart(4), k);
// Cars inside each other by more than 10 cm, each pair once.
const inside = new Map();
for (const { t, cars } of run.near ?? []) for (let i = 0; i < cars.length; i++) for (let j = i + 1; j < cars.length; j++) {
  const [ka, ia, ax, az, ah, al, aw] = cars[i], [kb, ib, bx, bz, bh, bl, bw] = cars[j];
  const deep = bodyOverlap({ x: ax, z: az, heading: ah }, { lengthM: al, totalWidthM: aw }, { x: bx, z: bz, heading: bh }, { lengthM: bl, totalWidthM: bw });
  if (!(deep >= 0.1)) continue;
  const key = `${ka} ${ia} + ${kb} ${ib}`, was = inside.get(key);
  inside.set(key, { from: was?.from ?? t, to: t, deep: Math.max(was?.deep ?? 0, deep), at: was?.at ?? [Math.round(ax), Math.round(az)] });
}
console.log(`${inside.size} pairs of cars inside each other within 200 m`);
for (const [k, v] of [...inside].sort((a, b) => b[1].deep - a[1].deep).slice(0, 12)) console.log(`  ${v.deep.toFixed(2)} m  ${v.from}-${v.to} s  ${k}  at ${v.at}`);
delete run.near;
run.inside = [...inside];
if (args.out) fs.writeFileSync(String(args.out), JSON.stringify({ url: url.href, step, seconds, pops, ...run }, null, 1));
if (args.max !== undefined && pops.length > Number(args.max)) process.exitCode = 1;
