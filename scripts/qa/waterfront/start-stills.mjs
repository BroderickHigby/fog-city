#!/usr/bin/env node
// The loading screen's pictures: each start that has one (pick.mjs STILL_STARTS) as the menu shows it once the city has loaded (the cab
// from behind, on its street), by day and by night. Writes waterfront/menu-starts/stills/<id>-<day|night>.webp
// (1280 px wide). The game picks the start as the page opens and shows its picture while the city loads
// (waterfront/menu-starts/pick.mjs).
//
//   node scripts/qa/waterfront/start-stills.mjs --url http://127.0.0.1:5173/waterfront/ [--only castro,ferry] [--looks day,night] [--car foschia-spider]
// Options: --car <player-car.mjs id> (default taxi), --quality medium|high (default medium), --settle <ms after the menu is ready> (default 25000),
// --jobs <pages at once> (default 2; a software renderer runs out of memory with more), --webp <0-100> (default 62).
// Needs `cwebp`, ImageMagick `magick` or `convert` on the PATH.
import { chromium } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { mkdir, rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { STILL_STARTS, OPENING_START, startStill } from '../../../waterfront/menu-starts/pick.mjs';

const OUT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../waterfront/menu-starts/stills');
const argv = process.argv.slice(2);
const opt = (name, fallback) => { const i = argv.indexOf('--' + name); return i >= 0 ? argv[i + 1] : fallback; };
const url = opt('url');
if (!url) throw Error('Usage: node start-stills.mjs --url <waterfront URL> [--only a,b] [--looks day,night]');
const only = opt('only')?.split(','), looks = opt('looks', 'day,night').split(',');
const quality = opt('quality', 'medium'), settle = Number(opt('settle', 25000)), jobs = Number(opt('jobs', 2)), webp = opt('webp', '62'), car = opt('car', 'taxi');
const WEATHER = { day: 'clear', night: 'night' };

function encode(png, out) {
  for (const [tool, args] of [['cwebp', ['-quiet', '-q', webp, '-m', '6', '-sharp_yuv', png, '-o', out]], ['magick', [png, '-quality', webp, '-define', 'webp:method=6', out]], ['convert', [png, '-quality', webp, '-define', 'webp:method=6', out]]]) {
    try { execFileSync(tool, args, { stdio: 'ignore' }); return; } catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
  throw Error('needs cwebp, magick or convert on the PATH');
}

await mkdir(OUT, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const work = (only ?? STILL_STARTS).flatMap((id) => looks.map((look) => ({ id, look })));
async function one({ id, look }) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  try {
    const at = new URL(url);
    // (perf: the test hook and no menu pan or postcard pile; texGate off: a slow renderer would hold textures back)
    // (the first race's grid is no view: the page starts on it when the opening race is offered)
    at.search = new URLSearchParams({ ...(id === OPENING_START ? { opening: '1' } : { view: id }), weather: WEATHER[look], cab: car, quality, perf: '1', texGate: '0', analytics: 'off' });
    await page.goto(at.href, { waitUntil: 'commit' });
    await page.waitForFunction(() => window.__waterfront?.info().mode === 'intro', null, { timeout: 900000, polling: 500 });
    await page.addStyleTag({ content: 'body > :not(#world) { display: none !important; }' });
    await page.waitForTimeout(settle);
    const file = path.join(OUT, startStill(id, WEATHER[look], car)), png = file.replace('.webp', '.png');
    await page.screenshot({ path: png, timeout: 900000 });
    encode(png, file);
    await rm(png);
    console.log('made', path.basename(file));
  } finally { await page.close(); }
}
const queue = work.slice();
await Promise.all(Array.from({ length: jobs }, async () => { while (queue.length) await one(queue.shift()); }));
await browser.close();
