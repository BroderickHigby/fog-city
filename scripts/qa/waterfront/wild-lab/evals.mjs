/**
 * The pass or fail tests of the task board ("Dinosaur and wild surprises around the city"), in the running game:
 *   WILD=trex node scripts/qa/waterfront/wild-lab/game.mjs OUT evals low
 * The last one (no frame over 0.1 s) needs a real graphics card: measured on the Mac.
 */
import { writeFileSync } from 'node:fs';
/** Where a player drives past each one: points on the street, and the speed (m/s). */
const PAST = {
  trex: { v: 14, road: [[-8961, 2899], [-9024, 2909], [-9126, 2932], [-9177, 2948], [-9235, 2968], [-9403, 3035], [-9523, 3083]] },
  serpent: { v: 14, road: [[-10273, 3496], [-10260, 3581], [-10248, 3707], [-10162, 4540]] },
  ufo: { v: 14, road: [[-4713, 4601], [-4742, 4775], [-4847, 4950]] },
  runaway: { v: 15, road: [[-1420, 393], [-1363, 384], [-1217, 361], [-1078, 338], [-944, 318], [-799, 294], [-654, 271], [-448, 238]] },
  bigfoot: { v: 12, road: [[-7336, -146], [-7392, -65], [-7362, 25], [-7287, 92], [-7230, 168], [-7148, 194], [-7064, 140], [-6969, 126], [-6881, 88]] },
  whale: { v: 11, road: [[-6826, -1439], [-6871, -1459], [-6913, -1478], [-6990, -1494], [-7078, -1495], [-7148, -1505], [-7202, -1519], [-7244, -1537], [-7259, -1551]] },
  plane: { v: 14, road: [[-6498, -906], [-6327, -871], [-5977, -821], [-5915, -821], [-5876, -846], [-5832, -883]] },
};
export default async function evals({ out, page, tick, shot, log }) {
  const ids = (process.env.WILD ?? Object.keys(PAST).join()).split(','), results = {};
  const probe = (id) => page.evaluate((k) => { const i = window.__waterfront.info(), w = window.__fogLoops.module('wild'); return { car: { x: i.car.x, z: i.car.z, h: i.car.heading, v: i.car.speed }, p: w.probe(k), live: Object.keys(w.info().live), note: window.__fogLoops.notes.info().showing?.title ?? null }; }, id);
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
    for (; waited < 40; waited += DT) { const at = await probe(id); if (at.p) break; if (Math.round(waited / DT) % 75 === 0) log(id, 'waits', JSON.stringify(at)); await tick(DT); }
    log(id, 'came after ' + waited.toFixed(1) + ' s');
    if (waited >= 40) { r['found within 2 minutes'] = { pass: false }; continue; }
    await page.evaluate(([x, z, a, s]) => window.__waterfront.placeCar(x, z, a, s), [...road[0], h(road[0], road[1]), v]);
    let seen = 0, first = null, t = 0, next = 1, said = null, walls = 0, still = 0, worst = 0, sunk = 0, keys = new Set(), modes = [], pics = 0;
    const hold = async (k, on) => { if (on === keys.has(k)) return; if (on) { keys.add(k); await page.keyboard.down(k); } else { keys.delete(k); await page.keyboard.up(k); } };
    for (; t < 60 && next < road.length; t += DT) {
      const { car, p, note } = await probe(id);
      if (note && note !== said) { said = note; log(id, t.toFixed(1), 'says: ' + note); }
      if (p.seen) { seen += DT; first ??= t; }
      if (p.wall && p.size > 0.001) { // (one that is away is nowhere)
        walls++; if (walls % 10 === 1) log(id, 'IN A WALL', JSON.stringify({ mode: p.mode, x: p.x, z: p.z })); }
      for (const f of p.feet) if (f.down) { worst = Math.max(worst, f.over); sunk = Math.min(sunk, f.over); }
      if (modes.at(-1) !== p.mode) { modes.push(p.mode); log(id, t.toFixed(1), p.mode, JSON.stringify({ away: +p.away.toFixed(0), seen: p.seen, near: p.near, v: +car.v.toFixed(1) })); }
      // (thrown over and lying there: the drive past is finished)
      still = Math.abs(car.v) < 1 ? still + DT : 0;
      if (still > 4 && seen > 0) break;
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
    for (let i = 0; i < 12 / DT; i++) { await tick(DT); const { p } = await probe(id); if (i > 1 / DT && ['notice', 'chase', 'gloat', 'rise', 'play', 'hunt', 'lift', 'calm', 'run', 'peek', 'cross', 'ride', 'come', 'rise', 'dive', 'drop'].includes(p?.mode)) bad++; }
    r['does not start in a mission'] = { pass: bad === 0, framesOn: bad };
    await page.evaluate(() => document.body.classList.remove('mission-live'));
    log(id, JSON.stringify(r, null, 1));
    writeFileSync(out + '/evals.json', JSON.stringify(results, null, 1));
  }
  writeFileSync(out + '/evals.json', JSON.stringify(results, null, 1));
}
evals.stay = true;
