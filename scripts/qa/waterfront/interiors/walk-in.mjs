// The browser's part of a building's pass or fail tests (waterfront/de-young/EVALS.md, 11 to 13 and 15): real keys walk the
// player from the path into the building and out again, the inside is fetched only there, and a picture of each room.
//
//   npx vite --port 5199 &
//   node scripts/qa/waterfront/interiors/walk-in.mjs OUT [--url=http://127.0.0.1:5199/waterfront/] [--house=de-young] [--only=court,deck] [--weather=clear,night] [--keys=0]
import fs from 'node:fs';
import { chromium } from '@playwright/test';
import { loadRaceCity } from '../../../../waterfront/race/field-table.mjs';
import { ferryAsHouse } from '../../../../waterfront/interiors/ferry-sign.mjs';
import { HOUSES } from '../../../../waterfront/interiors/houses.mjs';

const [out, ...rest] = process.argv.slice(2), opt = Object.fromEntries(rest.map((a) => a.replace(/^--/, '').split(/=(.*)/s).slice(0, 2)));
const house = [...HOUSES, ferryAsHouse()].find((h) => h.id === (opt.house ?? 'de-young')), { views, path } = JSON.parse(fs.readFileSync(new URL(`./${house.id}.json`, import.meta.url)));
const { world } = await loadRaceCity(), floor = house.floor(world), base = floor(...house.toWorld(...house.doors[0].at), 1e4) - house.plan.floor;
const heading = (from, to) => { const [x, z] = house.toWorld(...from), [a, b] = house.toWorld(...to); return Math.atan2(a - x, z - b); };
const t0 = Date.now(), say = (...a) => console.log(((Date.now() - t0) / 1000).toFixed(0) + 's', ...a);
let failed = 0;
const check = (ok, what) => { say(ok ? 'PASS' : 'FAIL', what); if (!ok) failed++; };

fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--mute-audio'] });
const page = await browser.newPage({ viewport: { width: Number(opt.w ?? 1280), height: Number(opt.h ?? 720) } });
page.setDefaultTimeout(400000);
page.on('crash', () => { say('page crashed (memory)'); process.exit(3); });
page.on('pageerror', (e) => { check(false, 'an error on the page: ' + e.message.slice(0, 300)); });
page.on('console', (m) => { if (/interiors|inside of|Shader|THREE.WebGLProgram/.test(m.text())) say('console', m.text().slice(0, 400)); });
const asked = [];
page.on('request', (r) => { if (house.model && r.url().includes(house.model)) asked.push(r.url()); });
await page.goto(`${opt.url ?? 'http://127.0.0.1:5199/waterfront/'}?perf=1&view=ferry&readyHold=1&weather=clear&quality=${opt.q ?? 'high'}`);
await page.waitForFunction(() => window.__waterfront?.info().mode === 'intro');
await page.evaluate(() => { const { scene, renderer } = window.__fcFrameTest, draw = renderer.render.bind(renderer); window.__skip = true; renderer.render = (s, c) => { if (!window.__skip || (s !== scene && window.__skip !== 'all')) draw(s, c); }; });
await page.waitForFunction(() => !document.getElementById('drive').disabled);
await page.evaluate(() => document.getElementById('drive').click());
await page.waitForFunction(() => window.__waterfront.info().mode === 'driver');
await page.waitForTimeout(3000);
if (house.model) check(asked.length === 0, 'at the Ferry Building nothing of the inside is fetched');

const at = (u, v) => { const [x, z] = house.toWorld(u, v); return { x, z }; };
await page.evaluate(({ x, z, h }) => { window.__waterfront.placeCar(x, z, h, 0); window.__waterfront.film({ clock: true }); }, { ...at(...path.car), h: heading(path.car, path.keys[0]) });
/** Let the city load, with nothing drawn. */
const settle = async (min = 8, most = 60) => { await page.evaluate(() => { window.__skip = 'all'; }); for (let calm = 0, n = 0; n < most && calm < 5; n++) {
  await page.evaluate(() => { window.__waterfront.tick(.1); window.__fcFrameTest.scene.updateMatrixWorld(); }); await page.waitForTimeout(400);
  calm = n > min && await page.evaluate(() => window.__waterfront.info().cityLoad?.settled !== false) ? calm + 1 : 0; } };
await settle(20);
await page.keyboard.press('f');
for (let k = 0; k < 40 && !await page.evaluate(() => { window.__waterfront.tick(.2); return window.__waterfront.info().onFoot; }); k++) await page.waitForTimeout(250);
const walker = () => page.evaluate(() => { const p = window.__waterfront.info().onFoot; return p && { x: p.x, y: p.y, z: p.z, heading: p.heading }; });
check(Boolean(await walker()), 'F gets the player out of the car');
const put = (u, v, h, y) => page.evaluate(([x, z, h, y]) => window.__waterfront.placeWalker(x, z, h, y), [...house.toWorld(u, v), h, y ?? true]);
const shoot = async (name, frames = 3) => {
  await page.evaluate(async (n) => { window.__skip = false; for (let k = 0; k < n; k++) { window.__waterfront.tick(.02); await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); } }, frames);
  await page.screenshot({ path: `${out}/${name}.png` });
  say(name, await page.evaluate(() => { window.__skip = true; const i = window.__waterfront.info(); return `${i.draws} draws, ${i.triangles} triangles`; }));
};

if (opt.keys !== '0') {
  await put(...path.keys[0], heading(path.keys[0], path.keys[1]));
  await settle();
  if (house.model) check(asked.length === 1, 'at the building the inside is fetched, once');
  const held = new Set(), hold = async (key, on) => { if (on === held.has(key)) return; held[on ? 'add' : 'delete'](key); await page.keyboard[on ? 'down' : 'up'](key); };
  let inside = false, stuck = null;
  await hold('w', true); await hold('Shift', true);
  for (const stop of path.keys.slice(1)) {
    const to = at(...stop);
    let p = await walker(), n = 0;
    for (; Math.hypot(to.x - p.x, to.z - p.z) > 1 && n < 300; n++) {
      const want = Math.atan2(to.x - p.x, p.z - to.z), off = Math.atan2(Math.sin(want - p.heading), Math.cos(want - p.heading));
      await hold('d', off > .06); await hold('a', off < -.06); await hold('Shift', Math.abs(off) < .4);
      p = await page.evaluate((n) => { window.__waterfront.advance(n); const p = window.__waterfront.info().onFoot; return { x: p.x, y: p.y, z: p.z, heading: p.heading }; }, Math.abs(off) > .3 ? 3 : 6);
      if (n % 40 === 0) say('  at', house.toPlan(p.x, p.z).map((q) => q.toFixed(1)).join(' '));
      inside ||= house.insideAt(...house.toPlan(p.x, p.z), p.y - base);
    }
    if (n >= 300) { stuck = `${stop}, stands at ${house.toPlan(p.x, p.z).map((q) => q.toFixed(1))}`; break; }
  }
  for (const key of [...held]) await hold(key, false);
  check(!stuck, 'with W, A, D and Shift only: in, through the rooms and out' + (stuck ? ': stuck on the way to ' + stuck : ''));
  const p = await walker();
  check(inside && !house.insideAt(...house.toPlan(p.x, p.z), p.y - base), 'the walk went inside and ends outside');
}
for (const weather of (opt.weather ?? 'clear,night').split(',')) {
  await page.evaluate((w) => { const s = document.getElementById('weather'); s.value = w; s.dispatchEvent(new Event('change')); window.__skip = true; }, weather);
  await page.waitForTimeout(6000); // (the sky's light on things is made anew)
  for (const v of views) {
    if (opt.only && !opt.only.split(',').includes(v.id)) continue;
    await put(...v.at, heading(v.at, v.to), v.floor === undefined ? undefined : base + v.floor);
    await (v.floor === undefined ? settle() : settle(2, 6)); // (a room needs nothing of the city)
    await shoot(`${v.id}-${weather}`, weather === 'night' && v.floor === undefined ? 10 : 2);
  }
}
await browser.close();
say(failed ? failed + ' FAILED' : 'all passed');
process.exit(failed ? 1 : 0);
