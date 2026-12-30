// node shoot.mjs OUT URL [phone] : the small map with its names at a few places. Never merge.
import { chromium } from '@playwright/test';
import fs from 'node:fs';
const [out, url, kind] = process.argv.slice(2), phone = kind === 'phone';
fs.mkdirSync(out, { recursive: true });
const places = [['mission', 'Valencia St', 1], ['sunset', 'Judah St', 1], ['north-beach', 'Columbus Ave', 1], ['marina', 'Chestnut St', 1]];
const b = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--mute-audio'] });
const c = await b.newContext(phone ? { viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1.5 } : { viewport: { width: 1280, height: 800 } });
const p = await c.newPage(); p.setDefaultTimeout(900000);
p.on('crash', () => { console.log('page crashed'); process.exit(3); });
p.on('pageerror', (e) => console.log('ERR', e.message.slice(0, 300)));
await p.route('**/mp/quick*', (r) => r.abort());
const t0 = Date.now(), T = () => ((Date.now() - t0) / 1000).toFixed(0) + 's';
await p.goto(url + '?perf=1&view=ferry&weather=clear&quality=low&analytics=off');
await p.waitForFunction(() => window.__waterfront?.info().mode === 'intro');
await p.evaluate(() => { const { scene, renderer } = window.__fcFrameTest, R = renderer.render.bind(renderer); window.__skip = false; renderer.render = (s, k) => (s === scene && window.__skip) ? undefined : R(s, k);
  const F = CanvasRenderingContext2D.prototype.fillText; window.__said = []; CanvasRenderingContext2D.prototype.fillText = function (t, ...a) { if (this.canvas.id === 'map') window.__said.push(t); return F.call(this, t, ...a); }; });
await p.waitForFunction(() => !document.getElementById('drive').disabled);
await p.evaluate(() => document.getElementById('drive').click());
await p.waitForFunction(() => window.__waterfront.info().mode === 'driver');
console.log('driver', T());
for (const [id, street] of places) try {
  await p.evaluate((street) => { window.__skip = true; const W = window.__waterfront, e = W.roadEdges().filter((e) => e.name?.toLowerCase() === street.toLowerCase()).sort((a, b) => a.points[0][1] - b.points[0][1]); const q = e[e.length >> 1].points, [ax, az] = q[0], [bx, bz] = q[1];
    W.placeCar((ax + bx) / 2, (az + bz) / 2, Math.atan2(bx - ax, az - bz), 0); W.film(null); }, street);
  for (let k = 0; k < 40; k++) { await p.evaluate(() => window.__waterfront.tick(.1)); await p.waitForTimeout(300); }
  await p.evaluate(() => { window.__said = []; }); await p.waitForTimeout(1500);
  await p.evaluate(async () => { window.__skip = false; for (let k = 0; k < 3; k++) { window.__waterfront.tick(.02); await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); } });
  const m = await p.evaluate(() => { const r = (e) => { if (!e) return null; const q = e.getBoundingClientRect(); return [q.left, q.top, q.width, q.height].map(Math.round); }; return { said: [...new Set(window.__said)], street: document.getElementById('street')?.textContent, map: r(document.getElementById('map')), sign: r(document.querySelector('#pg-open span')), card: r(document.getElementById('navcard')) }; });
  await p.screenshot({ path: `${out}/${phone ? 'phone' : 'computer'}-${id}.jpg`, type: 'jpeg', quality: 70, timeout: 300000 });
  console.log(T(), id, JSON.stringify(m));
} catch (e) { console.log(T(), id, 'FAIL', e.message.slice(0, 300)); }
await b.close();
