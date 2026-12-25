// node scripts/qa/waterfront/route-audit/drive.mjs URL [--side=right|left] [--past=-0.4] [--speed=13] [--streets=id,id] [--out=file.jsonl]
// Drives the player's car along one curb of the whole first route in the running game, with the keys, and
// fails when the ground throws it up or it cannot get free. URL: a served copy, e.g. http://127.0.0.1:5199/waterfront/
//   --past   metres past the curb line that the driver steers for: -0.4 rubs the curb and the parked cars,
//            1.2 runs with two wheels on the sidewalk, along the walls.
//   --streets  drive these streets of roads.json (in this order, then back) in place of the first route.
// The route comes in 80 m pieces. In front of an obstacle the driver backs out like a player, then goes round it.
import fs from 'node:fs';
import { chromium } from '@playwright/test';
import { firstRoute, streetsRoute } from './route.mjs';

const [url, ...rest] = process.argv.slice(2), opt = Object.fromEntries(rest.map((a) => a.replace(/^--/, '').split('=')));
if (!url) { console.log('usage: drive.mjs URL [--side=right|left] [--past=-0.4] [--speed=13] [--streets=id,id] [--out=file.jsonl]'); process.exit(2); }
const side = opt.side === 'left' ? -1 : 1, past = Number(opt.past ?? -0.4), speed = Number(opt.speed ?? 13), PIECE = 16;
/** Fails above these: metres above the road or sidewalk, m/s upward with the car off the ground (a hill alone
 * lifts a car at 5 m/s), and less than this many metres backed out. */
const LIMIT = { lift: 0.5, up: 3, off: 0.25, back: 2 };

/** In the page: one piece of the route. */
async function drivePiece({ R, side, past, speed }) {
  const W = window.__waterfront, down = {};
  const hold = (k, on) => { if (!!down[k] !== on) { down[k] = on; window.dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { key: k, code: 'Key' + k.toUpperCase(), bubbles: true })); } };
  const release = () => 'wasd'.split('').forEach((k) => hold(k, false));
  const turn = (a) => Math.atan2(Math.sin(a), Math.cos(a)), car = () => W.info().car;
  const put = (p, inset, v) => { W.placeCar(p.x + Math.cos(p.h) * side * (p.w / 2 - inset), p.z + Math.sin(p.h) * side * (p.w / 2 - inset), p.h, v); W.advance(2); };
  release();
  // (liftOff: metres right of the center line at the highest point, to tell the curb from a hillside beside it)
  const out = { id: `${R[0].leg} ${R[0].s} ${R[0].name}`, ok: false, lift: 0, up: 0, stops: [], tumbled: 0 };
  // (a wreck from the last piece can still hold the car for a moment)
  for (let n = 0; n < 12 && !out.ok; n++) { put(R[0], 1.3, speed); const c = car(); out.ok = Math.hypot(c.x - R[0].x, c.z - R[0].z) < R[0].w / 2 + 4; if (!out.ok) W.advance(60); }
  if (!out.ok) return out;
  let i = 0, still = 0;
  for (let t = 0; t < 420 && i < R.length - 1; t++) {
    const c = car();
    let best = Infinity;
    for (let k = Math.max(0, i - 2); k < Math.min(R.length, i + 8); k++) { const d = Math.hypot(R[k].x - c.x, R[k].z - c.z); if (d < best) { best = d; i = k; } }
    const q = R[i], off = (c.x - q.x) * Math.cos(q.h) + (c.z - q.z) * Math.sin(q.h), ahead = R[Math.min(R.length - 1, i + 2)].h;
    const e = turn(ahead + Math.max(-0.35, Math.min(0.35, (side * (q.w / 2 + past) - off) * 0.12)) - c.heading);
    hold('d', e > 0.03); hold('a', e < -0.03); hold('w', c.speed < speed);
    W.advance(2);
    const s = W.info(), d = s.car, [ground, tire] = W.surfaceProbe([[d.x, d.z]])[0], lift = d.y - Math.max(ground, tire ?? -Infinity);
    if (lift > out.lift) { out.lift = +lift.toFixed(2); out.liftAt = [+d.x.toFixed(1), +d.z.toFixed(1)]; out.liftOff = +((d.x - q.x) * Math.cos(q.h) + (d.z - q.z) * Math.sin(q.h)).toFixed(1); }
    if ((d.vy ?? 0) > out.up) { out.up = +d.vy.toFixed(1); out.upAt = [+d.x.toFixed(1), +d.z.toFixed(1)]; }
    if (s.suspension.tumble) out.tumbled++;
    still = Math.abs(d.speed) < 0.6 ? still + 1 : 0;
    if (still <= 20) continue;
    // Nose against something: back out, then carry on 15 m further, 3.4 m from the curb.
    release(); hold('s', true);
    let back = 0;
    for (let k = 0; k < 150 && back < 5; k++) { W.advance(2); const u = car(); back = Math.max(back, Math.hypot(u.x - d.x, u.z - d.z)); }
    hold('s', false); still = 0;
    // (a piece can start inside a parked car: that is this driver's fault, not the street's)
    if (i < 2 && back < 1 && !out.moved) { out.moved = true; put(R[3], 3.4, 4); continue; }
    out.stops.push({ x: +d.x.toFixed(1), z: +d.z.toFixed(1), off: +off.toFixed(1), back: +back.toFixed(1) });
    if (out.stops.length >= 3) break;
    put(R[Math.min(R.length - 1, i + 3)], 3.4, 4);
  }
  release();
  return out;
}

const { route } = opt.streets ? streetsRoute(opt.streets.split(',')) : await firstRoute();
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--mute-audio'] });
const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
page.setDefaultTimeout(400000);
await page.goto(url + '?perf=1&view=ferry&readyHold=1&weather=clear&quality=low');
await page.waitForFunction(() => window.__waterfront?.info().mode === 'intro');
// The physics is the subject: the city is not drawn.
await page.evaluate(() => { const { scene, renderer } = window.__fcFrameTest, render = renderer.render.bind(renderer); renderer.render = (s, c) => (s === scene ? undefined : render(s, c)); });
await page.waitForFunction(() => !document.getElementById('drive').disabled);
await page.evaluate(() => document.getElementById('drive').click());
await page.waitForFunction(() => window.__waterfront.info().mode === 'driver');
await page.evaluate(() => window.__waterfront.film({ clock: true }));
let pieces = 0, failed = 0;
for (let i = 0; i < route.length - 2; i += PIECE) {
  const R = route.slice(i, i + PIECE + 1).filter((p) => p.leg === route[i].leg);
  if (R.length < 3) continue;
  const r = await page.evaluate(drivePiece, { R, side, past, speed });
  const why = [!r.ok && 'not placed', r.lift > LIMIT.lift && 'thrown up', r.up > LIMIT.up && r.lift > LIMIT.off && 'thrown up', r.stops.some((s) => s.back < LIMIT.back) && 'stuck'].filter(Boolean);
  pieces++;
  if (why.length) { failed++; console.log(why[0], JSON.stringify(r)); }
  if (opt.out) fs.appendFileSync(opt.out, JSON.stringify(r) + '\n');
}
console.log(`${pieces} pieces of 80 m on the ${side > 0 ? 'right' : 'left'} side, ${failed} failed`);
await browser.close();
process.exit(failed ? 1 : 0);
