#!/usr/bin/env node
// The loading screen's pictures: each start that has one (pick.mjs STILL_STARTS) as the menu shows it once the city has loaded (the cab
// from behind, on its street), by day, by night and at golden hour. Writes waterfront/menu-starts/stills/<id>-<look>.webp and a
// smaller copy for phones, <id>-<look>.phone.webp (pick.mjs STILL_SIZES); for the opening also a 40-pixel first view that the build
// puts in the page (STILL_PREVIEW). The game picks the start as the page opens and shows its picture full screen while the city
// loads (waterfront/menu-starts/loading-photo.mjs).
//
// The pictures are wide (about 2.2 : 1, as a phone held sideways). The game keeps its camera's height of view on every screen, so
// a picture this wide, scaled to the screen's height and cut at the sides, shows what the first frame shows on a phone, a
// laptop or an iPad alike: the picture can fade into the live game. The other race cars and the traffic are left out: they
// come a moment after the first frame, and the road is clear in front of the taxi.
//
//   node scripts/qa/waterfront/start-stills.mjs --url http://127.0.0.1:5173/waterfront/ [--only castro,ferry] [--looks day,night,golden]
// Options: --quality medium|high (default medium), --settle <ms after the streets round the cab are complete> (default 25000),
// --jobs <pages at once> (default 2; a software renderer runs out of memory with more), --webp <0-100> (default 62).
// `golden` needs a game with that weather (art/presets.js WEATHER_CHOICES): the page starts in daylight with a weather it does not know.
// Needs ImageMagick `magick` or `convert` on the PATH (with WebP), or `cwebp`.
import { chromium } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { mkdir, rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { STILL_STARTS, STILL_SIZES, STILL_PREVIEW, OPENING_START, stillFile } from '../../../waterfront/menu-starts/pick.mjs';

const OUT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../waterfront/menu-starts/stills');
const argv = process.argv.slice(2);
const opt = (name, fallback) => { const i = argv.indexOf('--' + name); return i >= 0 ? argv[i + 1] : fallback; };
const url = opt('url');
if (!url) throw Error('Usage: node start-stills.mjs --url <waterfront URL> [--only a,b] [--looks day,night,golden]');
const only = opt('only')?.split(','), looks = opt('looks', 'day,night').split(',');
const quality = opt('quality', 'medium'), settle = Number(opt('settle', 25000)), jobs = Number(opt('jobs', 2)), webp = opt('webp', '62');
const WEATHER = { day: 'clear', night: 'night', golden: 'golden' };
for (const look of looks) if (!WEATHER[look]) throw Error('unknown look ' + look);

/** png -> webp at `size` [w, h] (the capture's own size needs no scaling). */
function encode(png, out, [w, h], scale) {
  const resize = scale ? [`${w}x${h}!`] : [];
  for (const [tool, args] of [
    ['cwebp', ['-quiet', '-q', webp, '-m', '6', '-sharp_yuv', ...(scale ? ['-resize', String(w), String(h)] : []), png, '-o', out]],
    ['magick', [png, ...(scale ? ['-filter', 'Lanczos', '-resize', ...resize] : []), '-quality', webp, '-define', 'webp:method=6', out]],
    ['convert', [png, ...(scale ? ['-filter', 'Lanczos', '-resize', ...resize] : []), '-quality', webp, '-define', 'webp:method=6', out]],
  ]) {
    try { execFileSync(tool, args, { stdio: 'ignore' }); return; } catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
  throw Error('needs cwebp, magick or convert on the PATH');
}

await mkdir(OUT, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || process.env.CHROMIUM_PATH || undefined, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const work = (only ?? STILL_STARTS).flatMap((id) => looks.map((look) => ({ id, look })));
const [width, height] = STILL_SIZES.wide;
async function one({ id, look }) {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
  try {
    const at = new URL(url);
    // (perf: the test hook and no menu pan or postcard pile; texGate off: a slow renderer would hold textures back)
    // (the first race's grid is no view: the page starts on it when the opening race is offered)
    at.search = new URLSearchParams({ ...(id === OPENING_START ? { opening: '1' } : { view: id }), weather: WEATHER[look], quality, perf: '1', texGate: '0', analytics: 'off' });
    await page.goto(at.href, { waitUntil: 'commit' });
    await page.waitForFunction(() => window.__waterfront?.info().mode === 'intro', null, { timeout: 900000, polling: 500 });
    await page.addStyleTag({ content: 'body > :not(#world) { display: none !important; }' });
    // (nothing near the cab is still arriving: air-perf/ready.js)
    await page.waitForFunction(() => window.__airPerf?.info().ready?.cityReady, null, { timeout: 900000, polling: 500 });
    await page.waitForTimeout(settle);
    // Without the traffic, the race's cars (by their names) and rivals in a car of the taxi's kind (vehicle.js, a node `cab`).
    // Their models can still be arriving: look again until ten seconds bring no new one.
    const hideCars = () => page.evaluate(() => {
      const { scene } = window.__fcFrameTest, { car } = window.__waterfront.info(), cars = new Set();
      scene.traverse((o) => {
        if (/^(race-(grid|rival|pack):|traffic$)/.test(o.name)) cars.add(o);
        if (o.name !== 'cab') return;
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
    const png = path.join(OUT, `${id}-${look}.png`);
    await page.screenshot({ path: png, timeout: 900000 });
    for (const [size, dims] of Object.entries(STILL_SIZES)) encode(png, path.join(OUT, stillFile(id, look, size)), dims, size !== 'wide');
    if (id === OPENING_START) encode(png, path.join(OUT, stillFile(id, look, 'preview')), STILL_PREVIEW, true);
    await rm(png);
    console.log('made', Object.keys(STILL_SIZES).map((size) => stillFile(id, look, size)).join(', '));
  } finally { await page.close(); }
}
const queue = work.slice();
await Promise.all(Array.from({ length: jobs }, async () => { while (queue.length) await one(queue.shift()); }));
await browser.close();
