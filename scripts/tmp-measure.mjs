// Measures the release check's picture, before and after, in turn on one machine. Scratch, never merge.
import { chromium } from '@playwright/test'; import fs from 'node:fs';
import { stillPicture, wrong } from './qa/waterfront/still-picture.mjs';
const [url, out, weather = 'golden', times = '8'] = process.argv.slice(2); fs.mkdirSync(out, { recursive: true });
const b = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ['--mute-audio', '--enable-unsafe-swiftshader', '--use-angle=swiftshader'] });
const c = await b.newContext({ viewport: { width: 480, height: 320 }, deviceScaleFactor: 1 }), p = await c.newPage(); p.setDefaultTimeout(400000);
let errors = 0; p.on('pageerror', (e) => { errors++; console.log('ERR', e.message.slice(0, 200)); });
await p.goto(url + '?perf=1&view=ferry&mp=0&quality=low&analytics=off&weather=' + weather, { waitUntil: 'domcontentloaded' });
await p.waitForFunction(() => window.__waterfront?.info().mode === 'intro' && !document.getElementById('drive').disabled, null, { polling: 250 });
await p.evaluate(() => document.getElementById('drive').click());
await p.waitForFunction(() => window.__waterfront?.info().cityLoad.settled, null, { polling: 500 });
const cdp = async () => { const s = await c.newCDPSession(p); try { return (await s.send('Page.captureScreenshot', { format: 'jpeg', quality: 78 })).data; } finally { await s.detach().catch(() => {}); } };
const drive = async () => { await p.keyboard.down('ArrowUp'); const f = await p.evaluate(async () => { const f = []; let t = await new Promise(requestAnimationFrame); const t0 = t, x = window.__waterfront.info().car; while (f.length < 6 || t - t0 < 3000) { const n = await new Promise(requestAnimationFrame); f.push(Math.round(n - t)); t = n; } const y = window.__waterfront.info().car; return { frames: f, metres: +Math.hypot(x.x - y.x, x.z - y.z).toFixed(1) }; }); await p.keyboard.up('ArrowUp'); return f; };
const rows = [];
const show = (s) => ({ free: +s.free.toFixed(2), spread: +s.spread.toFixed(1), alike: +s.alike.toFixed(3) });
const cache = []; // the pictures seen before: each is a wrong answer for a later moment
for (let n = 0; n < +times; n++) {
  if (n % 3 === 2) await p.keyboard.down('ArrowLeft');
  const f = await drive(); await p.keyboard.up('ArrowLeft');
  const s = await stillPicture(p, cdp);
  rows.push(s); console.log('GOOD', weather, n, JSON.stringify({ ...show(s), ms: s.times.hold + s.times.picture + s.times.on, metres: f.metres, slowestFrame: Math.max(...f.frames) }));
  for (const [k, old] of cache.entries()) { const o = await stillPicture(p, async () => old); console.log('OLD', weather, n, 'picture', k, JSON.stringify(show(o))); if (k >= 2) break; }
  cache.push(s.data); if (n < 2) fs.writeFileSync(`${out}/${weather}-${n}.jpg`, Buffer.from(s.data, 'base64'));
}
// On and on: the game drives after it.
console.log('AFTER', JSON.stringify(await drive()));
// Broken on purpose, 1: nothing is drawn any more. 2: the browser shows an old picture (a copy lies over the canvas).
const broken = async (name, take = cdp) => { const s = await stillPicture(p, take); console.log('BROKEN', weather, name, 'free', s.free.toFixed(2), 'spread', s.spread.toFixed(1), 'alike', s.alike.toFixed(3), '->', wrong(s) ?? 'NOT SEEN'); fs.writeFileSync(`${out}/${weather}-broken-${name}.jpg`, Buffer.from(s.data, 'base64')); };
await p.evaluate(() => { const c = [...document.querySelectorAll('canvas')].sort((a, b) => b.width * b.height - a.width * a.height)[0]; const d = document.createElement('div'); d.id = 'old'; d.style.cssText = 'position:fixed;inset:0;z-index:1;background:linear-gradient(90deg,#fff,#000 30%,#fff 60%,#222)'; c.after(d); });
await broken('covered');
await p.evaluate(() => { document.getElementById('old').remove(); for (const k of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced']) WebGL2RenderingContext.prototype[k] = function () {}; const c = [...document.querySelectorAll('canvas')].sort((a, b) => b.width * b.height - a.width * a.height).find((x) => x.getContext('webgl2')), m = c.getContext('webgl2').getExtension('WEBGL_multi_draw'); if (m) for (const k of ['multiDrawElementsWEBGL', 'multiDrawArraysWEBGL', 'multiDrawElementsInstancedWEBGL', 'multiDrawArraysInstancedWEBGL']) Object.defineProperty(m, k, { value() {} }); });
await p.waitForTimeout(6000); await broken('nothing-drawn');
console.log('page errors', errors); await b.close();
