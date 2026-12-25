#!/usr/bin/env node
// Bake, step 1: takes the finished street out of the running full game. The game drives to a place every 100 m of the course,
// waits until the city around it is there, and hands over each shape near the course as it is drawn: places, colors, pictures.
//
//   node waterfront/build.mjs --public-release SITE                                   (the full game)
//   node scripts/assets/phone-street/capture.mjs SITE CAPTURE [--every 100]           (15 minutes, about 900 MB)
//
// Nothing is drawn meanwhile: the graphics calls do nothing, so a computer without a graphics chip is fast enough.
import fs from 'node:fs';
import http from 'node:http';
import { chromium } from '@playwright/test';
import { serveDir } from '../../serve-waterfront.mjs';
import { installCapture } from './capture-page.mjs';
import { COURSE } from './course.mjs';

const [site, out, ...rest] = process.argv.slice(2), every = rest[0] === '--every' ? Number(rest[1]) : 100;
if (!site || !out || !(every > 0)) throw Error('usage: capture.mjs SITE CAPTURE [--every METRES]');
for (const folder of ['shapes', 'pictures']) fs.mkdirSync(`${out}/${folder}`, { recursive: true });
const began = Date.now(), say = (...words) => console.log(((Date.now() - began) / 1000).toFixed(0).padStart(5), ...words);

let bytes = 0;
const port = 4300 + Math.floor(Math.random() * 400), files = http.createServer((ask, answer) => {
  answer.setHeader('access-control-allow-origin', '*'); answer.setHeader('access-control-allow-headers', '*'); answer.setHeader('access-control-allow-private-network', 'true');
  if (ask.method === 'OPTIONS') return answer.end();
  const name = /^\/((?:shapes|pictures)\/\w+\.(?:bin|png)|\w+\.json)$/.exec(ask.url)?.[1];
  if (!name) { answer.statusCode = 404; return answer.end(); }
  ask.on('data', (part) => { bytes += part.length; }); ask.pipe(fs.createWriteStream(`${out}/${name}`)).on('finish', () => answer.end('ok'));
});
await serveDir(site, port, { gzip: true });
await new Promise((ready) => files.listen(0, '127.0.0.1', ready));

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--js-flags=--max-old-space-size=8000', '--disable-web-security'] });
const context = await browser.newContext({ viewport: { width: 480, height: 270 }, bypassCSP: true });
await context.addInitScript(() => {
  // (three tells its developer tools about every scene)
  globalThis.__THREE_DEVTOOLS__ = new EventTarget(); window.seenByThree = [];
  globalThis.__THREE_DEVTOOLS__.addEventListener('observe', (e) => window.seenByThree.push(e.detail));
  const gl = WebGL2RenderingContext.prototype, extension = gl.getExtension;
  for (const call of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced', 'drawRangeElements']) gl[call] = () => {};
  gl.getExtension = function (name) {
    const it = extension.call(this, name);
    if (it && /multi_draw/i.test(name)) for (const call of Object.getOwnPropertyNames(Object.getPrototypeOf(it))) if (/^multiDraw/.test(call)) it[call] = () => {};
    return it;
  };
});
const page = await context.newPage();
page.on('pageerror', (e) => say('error in the page:', e.message.slice(0, 200)));
// (geomFree, texGate: the page keeps its shapes and pictures after it gave them to the graphics chip; treeCards: a far tree is a light shape, not a picture)
await page.goto(`http://127.0.0.1:${port}/?analytics=off&perf=1&mp=0&board=0&quality=high&geomFree=0&texGate=0&treeCards=0`, { waitUntil: 'commit', timeout: 120_000 });
await page.waitForFunction(() => { try { return window.__fcLoad.info().settled; } catch { return false; } }, null, { timeout: 300_000, polling: 500 }); // (it throws until the game has started)
say('the city is there');
await page.evaluate(installCapture, { points: COURSE.points.map(([x, z]) => [x, z]), to: `http://127.0.0.1:${files.address().port}` });
for (let i = 0; i < COURSE.points.length; i += Math.round(every / COURSE.step)) {
  const [x, z, , heading] = COURSE.points[i];
  await page.evaluate(([x, z, heading]) => window.__waterfront.placeCar(x, z, heading, 0), [x, z, heading]);
  await new Promise((done) => setTimeout(done, i ? 2500 : 5000)); // (the city around the car loads)
  say(`${i * COURSE.step} m`, JSON.stringify(await page.evaluate(([x, z]) => window.capture.stop(x, z), [x, z])), `${Math.round(bytes / 1e6)} MB`);
}
const end = await page.evaluate(() => window.capture.finish());
say('done', JSON.stringify(end), `${Math.round(bytes / 1e6)} MB`);
await browser.close();
if (end.lost) console.error(`${end.lost} pictures could not be read (pictures.json says why). The page let them go too early?`);
process.exit(end.lost ? 1 : 0); // (the two servers have open lines)
