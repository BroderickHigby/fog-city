#!/usr/bin/env node
// The loading picture of the small phone game, taken from the game itself: its first live view, without the words and the
// buttons. The game stands still in the moment in which the loading picture gives way to it, so the two are the same.
// The camera keeps its height of view on every screen, so a picture as wide as a phone held sideways (2.2 : 1), scaled to the
// screen's height and cut at the sides, lies on the first frame of every iPhone and iPad. A phone held upright has a picture of
// its own (1 : 2): there the camera keeps its width of view, and the car stands in the middle.
//
//   node waterfront/phone-race/build.mjs <empty folder>, serve that folder, then
//   node scripts/assets/phone-cover.mjs --url http://127.0.0.1:4173/ [--channel chrome]
//
// Writes the page's covers, waterfront/phone-race/title.webp and title-tall.webp (build the game again after it), and the first for the
// app's launch screen, ios/FogCityGame/Assets.xcassets/LaunchPicture.imageset (Opening.storyboard, GameController). With FC_COURSE=gate,
// and a build of that piece, it writes the two covers of the second piece into its own folder.
import { chromium } from '@playwright/test';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { COURSE_ID, NOW } from './phone-course.mjs';

const top = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..'), launch = 'ios/FogCityGame/Assets.xcassets/LaunchPicture.imageset/';
const argv = process.argv.slice(2), opt = (name) => { const i = argv.indexOf('--' + name); return i >= 0 ? argv[i + 1] : undefined; };
if (!opt('url')) throw Error('Usage: node scripts/assets/phone-cover.mjs --url <the small phone game, served> [--channel chrome]');
const PHONE = [1440, 648], WIDE = [1920, 864], TALL = [720, 1440];
/** The window in which the game is drawn, and the files made from it. */
const VIEWS = [
  [PHONE, [
    [`${NOW.folder}title.webp`, PHONE, 'image/webp', .66],
    ...(COURSE_ID === 'piers' ? [[launch + 'cover.png', WIDE, 'image/png']] : []), // (no .jpg in this repository: tests/assets/privacy.test.ts)
  ]],
  [TALL, [[`${NOW.folder}title-tall.webp`, TALL, 'image/webp', .66]]],
];

const browser = await chromium.launch({ channel: opt('channel'), executablePath: process.env.CHROME_PATH || process.env.CHROMIUM_PATH || undefined,
  args: ['--use-angle=' + (process.platform === 'darwin' ? 'metal' : 'swiftshader'), '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--mute-audio'] });
try {
  const table = await browser.newPage(); // (Chromium's own encoders: no other tool is needed)
  for (const [[wide, high], files] of VIEWS) {
    // (drawn at twice the size of the phone's picture and made smaller: clean edges)
    const page = await browser.newPage({ viewport: { width: wide, height: high }, deviceScaleFactor: 2 });
    page.on('console', (m) => { if (m.type() === 'error') console.error('page:', m.text().slice(0, 300)); });
    await page.addInitScript(() => {
      const next = window.requestAnimationFrame.bind(window);
      window.requestAnimationFrame = (fn) => (document.body?.dataset.screen === 'title' ? 0 : next(fn)); // it stands still from its first title frame
    });
    await page.goto(opt('url'), { waitUntil: 'commit' });
    await page.waitForFunction(() => ['title', 'fail'].includes(document.body?.dataset.screen), null, { timeout: 900000, polling: 250 });
    if (await page.evaluate(() => document.body.dataset.screen) === 'fail') throw Error('The game did not load.');
    await page.addStyleTag({ content: 'body > :not(#view) { display: none !important; }' });
    await page.waitForTimeout(1000);
    const png = (await page.screenshot({ timeout: 900000 })).toString('base64');
    await page.close();
    for (const [file, [width, height], type, quality] of files) {
      const out = Buffer.from(await table.evaluate(async ({ png, width, height, type, quality }) => {
        const picture = await createImageBitmap(await (await fetch('data:image/png;base64,' + png)).blob(), { resizeWidth: width, resizeHeight: height, resizeQuality: 'high' });
        const canvas = new OffscreenCanvas(width, height);
        canvas.getContext('2d').drawImage(picture, 0, 0);
        const blob = await canvas.convertToBlob({ type, quality });
        return new Promise((done) => { const reader = new FileReader(); reader.onload = () => done(reader.result.split(',')[1]); reader.readAsDataURL(blob); });
      }, { png, width, height, type, quality }), 'base64');
      await writeFile(path.join(top, file), out);
      console.log(`${file}  ${width} x ${height}  ${(out.length / 1000).toFixed(0)} kB`);
    }
  }
} finally { await browser.close(); }
