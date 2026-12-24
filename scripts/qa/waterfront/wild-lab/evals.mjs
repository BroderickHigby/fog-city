/**
 * The pass or fail tests of the task board ("Dinosaur and wild surprises around the city"), in the running game:
 *   WILD=trex node scripts/qa/waterfront/wild-lab/game.mjs OUT evals low
 * The last one (no frame over 0.1 s) needs a real graphics card: measured on the Mac.
 */
import { writeFileSync } from 'node:fs';
/** Where a player drives past each one: points on the street, and the speed (m/s). */
const PAST = {
  trex: { v: 14, road: [[-8961, 2899], [-9024, 2909], [-9126, 2932], [-9177, 2948], [-9235, 2968], [-9403, 3035], [-9523, 3083]] },
};
export default async function evals({ out, page, tick, shot, log }) {
  const ids = (process.env.WILD ?? Object.keys(PAST).join()).split(','), results = {};
  const probe = (id) => page.evaluate((k) => { const i = window.__waterfront.info(), w = window.__fogLoops.module('wild'); return { car: { x: i.car.x, z: i.car.z, h: i.car.heading, v: i.car.speed }, p: w.probe(k), live: Object.keys(w.info().live) }; }, id);
  const DT = 1 / 15;
  for (let i = 0; i < 5; i++) await tick(DT);
  for (const id of ids) {
    const r = (results[id] = {}), { road, v } = PAST[id];
    const start = await probe(id);
    r['loads only when near'] = { pass: !start.live.includes(id), loadedAtStart: start.live };
    // --- drive past, as a player who does not look for it
    const h = (a, b) => Math.atan2(b[0] - a[0], -(b[1] - a[1]));
    await page.evaluate(([x, z, a, s]) => window.__waterfront.placeCar(x, z, a, s), [...road[0], h(road[0], road[1]), 0]);
    let waited = 0;
    for (; waited < 120 && !(await probe(id)).p; waited += DT) await tick(DT);
    await page.evaluate(([x, z, a, s]) => window.__waterfront.placeCar(x, z, a, s), [...road[0], h(road[0], road[1]), v]);
    let seen = 0, first = null, t = 0, next = 1, walls = 0, worst = 0, sunk = 0, keys = new Set(), modes = [], pics = 0;
    const hold = async (k, on) => { if (on === keys.has(k)) return; if (on) { keys.add(k); await page.keyboard.down(k); } else { keys.delete(k); await page.keyboard.up(k); } };
    for (; t < 60 && next < road.length; t += DT) {
      const { car, p } = await probe(id);
      if (p.seen) { seen += DT; first ??= t; }
      if (p.wall) walls++;
      for (const f of p.feet) if (f.down) { worst = Math.max(worst, f.over); sunk = Math.min(sunk, f.over); }
      if (modes.at(-1) !== p.mode) { modes.push(p.mode); log(id, t.toFixed(1), p.mode, JSON.stringify({ away: +p.away.toFixed(0), seen: p.seen, near: p.near, v: +car.v.toFixed(1) })); }
      while (next < road.length && Math.hypot(road[next][0] - car.x, road[next][1] - car.z) < 14) next++;
      if (next >= road.length) break;
      const off = h([car.x, car.z], road[next]) - car.h, turn = Math.atan2(Math.sin(off), Math.cos(off));
      await hold('a', turn < -0.05); await hold('d', turn > 0.05); await hold('w', car.v < v);
      if (p.seen && pics < 8 && Math.floor(seen) >= pics) await shot(id + '-past-' + pics++);
      await tick(DT);
    }
    for (const k of [...keys]) await hold(k, false);
    r['found within 2 minutes'] = { pass: first !== null && first + waited < 120, seconds: first };
    r['seen for 5 seconds by a player who drives past'] = { pass: seen >= 5, seconds: +seen.toFixed(1), of: +t.toFixed(1), modes };
    r['feet on the ground, not in a building'] = { pass: walls === 0 && worst < 0.15 && sunk > -0.15, inWalls: walls, over: +worst.toFixed(3), under: +sunk.toFixed(3) };
    // --- a mission: it leaves the player alone
    await page.evaluate(([x, z, a]) => { document.body.classList.add('mission-live'); window.__waterfront.placeCar(x, z, a, 0); }, [...road[2], 0]);
    let bad = 0;
    for (let i = 0; i < 12 / DT; i++) { await tick(DT); const { p } = await probe(id); if (i > 1 / DT && ['notice', 'chase', 'gloat'].includes(p?.mode)) bad++; }
    r['does not start in a mission'] = { pass: bad === 0, framesOn: bad };
    await page.evaluate(() => document.body.classList.remove('mission-live'));
    log(id, JSON.stringify(r, null, 1));
  }
  writeFileSync(out + '/evals.json', JSON.stringify(results, null, 1));
}
evals.stay = true;
