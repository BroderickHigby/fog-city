#!/usr/bin/env node
// Takes the poster of the loading screen from the running game: the first race's start line in the light a first visit opens
// in, with the game's own car, seen from behind. The game shows it in front of every start until it is ready
// (waterfront/menu-starts/loading-photo.mjs). Writes waterfront/menu-starts/poster.webp, a smaller copy for phones and a
// 40-pixel first view that the build puts in the page (pick.mjs POSTER).
//
// The game keeps its camera's height of view on every screen, so a picture this wide (about 2.2 : 1), scaled to the screen's
// height and cut at the sides, shows what the first frame of that start shows on a phone, a laptop or an iPad alike. The other
// race cars and the traffic are left out: the road is clear in front of the player's car.
//
//   node scripts/qa/waterfront/poster.mjs --url http://127.0.0.1:5173/waterfront/ [--quality medium|high] [--webp 62]
//     [--settle <ms after the streets round the car are complete>] [--start <id of sticky/opening-starts.mjs>]
// With --start, another start's poster: waterfront/menu-starts/posters/<id>.webp and its two smaller copies.
// About 7 minutes with a software renderer, and up to 6 GB: one at a time on a small machine. Needs `cwebp` on the PATH, or ImageMagick
// `magick` or `convert` with WebP (version 6 pays no attention to the quality).
import { chromium } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { mkdir, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { OPENING_WEATHER } from '../../../waterfront/art/presets.js';
import { POSTER } from '../../../waterfront/menu-starts/pick.mjs';
import { DEFAULT_CAR } from '../../../waterfront/player-car.mjs';
import { FERRY_START, OPENING_STARTS } from '../../../waterfront/sticky/opening-starts.mjs';

const OUT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../waterfront/menu-starts');
const argv = process.argv.slice(2);
const opt = (name, fallback) => { const i = argv.indexOf('--' + name); return i >= 0 ? argv[i + 1] : fallback; };
const url = opt('url');
if (!url) throw Error('Usage: node poster.mjs --url <waterfront URL> [--quality medium|high] [--webp 62] [--settle 25000]');
const webp = opt('webp', '62'), start = opt('start', FERRY_START);
if (!Object.hasOwn(OPENING_STARTS, start)) throw Error('No such start: ' + start);
/** The files' folder and first name: the Ferry Building's poster keeps the plain one. */
const folder = start === FERRY_START ? OUT : path.join(OUT, 'posters'), base = start === FERRY_START ? 'poster' : start;

/** The most a poster may weigh (bytes): it shares the line with the game's first files, and every preview stands in the page itself. */
const LIMIT = { wide: 150000, phone: 85000, preview: 350 };
/** Encoded at --webp, and at a lower quality while it weighs too much (a street with many leaves). Returns the quality used. */
async function encodeWithin(png, out, dims, scale, limit) {
  for (let q = Number(webp); ; q -= 4) {
    encode(png, out, dims, scale, String(q));
    if ((await stat(out)).size <= limit) return q;
    if (q <= 20) throw Error(`${path.basename(out)} stays over ${limit} bytes`);
  }
}

/** png -> webp at `size` [w, h] (the capture's own size needs no scaling). */
function encode(png, out, [w, h], scale, webp) {
  const magick = [png, ...(scale ? ['-filter', 'Lanczos', '-resize', `${w}x${h}!`] : []), '-quality', webp, '-define', 'webp:method=6', out];
  for (const [tool, args] of [
    ['cwebp', ['-quiet', '-q', webp, '-m', '6', '-sharp_yuv', ...(scale ? ['-resize', String(w), String(h)] : []), png, '-o', out]],
    ['magick', magick], ['convert', magick],
  ]) {
    try { execFileSync(tool, args, { stdio: 'ignore' }); return; } catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
  throw Error('needs cwebp, magick or convert on the PATH');
}

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || process.env.CHROMIUM_PATH || undefined, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
try {
  const [width, height] = POSTER.wide, page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 }), at = new URL(url);
  // (perf: the test hook, and no menu pan or postcard pile; texGate off: a slow renderer would hold textures back)
  at.search = new URLSearchParams({ opening: '1', weather: OPENING_WEATHER, cab: DEFAULT_CAR, quality: opt('quality', 'medium'), perf: '1', texGate: '0', analytics: 'off', start });
  await page.goto(at.href, { waitUntil: 'commit' });
  await page.waitForFunction(() => window.__waterfront?.info().mode === 'intro', null, { timeout: 900000, polling: 500 });
  await page.addStyleTag({ content: 'body > :not(#world) { display: none !important; }' });
  // (nothing near the car is still arriving: air-perf/ready.js)
  await page.waitForFunction(() => window.__airPerf?.info().ready?.cityReady, null, { timeout: 900000, polling: 500 });
  // (then the detailed models that take the place of simple ones, such as the palms and the benches: nothing on the line for
  // ten seconds, load-time/index.js, or ten minutes at most)
  for (let quiet = 0, end = Date.now() + 600000; quiet < 10 && Date.now() < end; quiet++) {
    if (await page.evaluate(() => window.__loadGate?.stats().inflight ?? 0)) quiet = -1;
    await page.waitForTimeout(1000);
  }
  await page.waitForTimeout(Number(opt('settle', 25000)));
  // Without the sculptures that stand in the roadway, the traffic, the race's cars (by their names) and rivals in a car of the taxi's kind (vehicle.js, a node `cab`).
  // Their models can still be arriving: look again until ten seconds bring no new one.
  const hideCars = () => page.evaluate(() => {
    const { scene } = window.__fcFrameTest, { car } = window.__waterfront.info(), cars = new Set();
    scene.traverse((o) => {
      if (/^(race-(grid|rival|pack):|traffic$)/.test(o.name)) cars.add(o);
      // (a sculpture in the roadway: the race takes it off the street, race/index.js art)
      if (o.name.startsWith('public-art:')) {
        const dx = o.position.x - car.x, dz = o.position.z - car.z, ahead = dx * Math.sin(car.heading) - dz * Math.cos(car.heading);
        if (ahead > 0 && ahead < 200 && Math.abs(dx * Math.cos(car.heading) + dz * Math.sin(car.heading)) < 9) cars.add(o);
      }
      // (a car of the taxi's kind, and the dark patch under it, which stands in the scene by itself: vehicle.js contactShadow)
      if (o.name !== 'cab' && o.name !== 'car:sky-shade') return;
      let root = o;
      while (root.parent !== scene) root = root.parent;
      if (Math.hypot(root.position.x - car.x, root.position.z - car.z) > 1) cars.add(root);
    });
    let found = 0;
    for (const o of cars) if (!o.userData.outOfThePicture) {
      found++;
      o.userData.outOfThePicture = true;
      Object.defineProperty(o, 'visible', { get: () => false, set() {} });
    }
    return found;
  });
  for (let quiet = 0; quiet < 5; quiet++) {
    if (await hideCars()) quiet = -1;
    await page.waitForTimeout(2000);
  }
  await mkdir(folder, { recursive: true });
  const png = path.join(folder, base + '.png');
  await page.screenshot({ path: png, timeout: 900000 });
  const used = {};
  for (const [size, dims] of Object.entries(POSTER)) used[size] = await encodeWithin(png, path.join(folder, size === 'wide' ? `${base}.webp` : `${base}.${size}.webp`), dims, size !== 'wide', start === FERRY_START ? Infinity : LIMIT[size]);
  if (!argv.includes('--keep')) await rm(png);
  console.log(`made ${base}.webp, ${base}.phone.webp and ${base}.preview.webp, quality ${JSON.stringify(used)}`);
} finally { await browser.close(); }
