// The cars that stand at the curbs of the test road (car-numbers.mjs ROAD), for the robots that drive into one of them.
import { ROAD, lineOf, place } from './car-numbers.mjs';

/** The cars at the road's curbs from `from` to `to` metres, [along, across, id, model, half width], from the south. (The game looks 30 m far for them.) */
export const atCurb = (s, from, to) => s.eval(({ x, z, heading, from, to }) => {
  const sin = Math.sin(heading), cos = Math.cos(heading), all = new Map();
  for (let a = from; a <= to; a += 40) {
    const { kerb, parked } = window.__waterfront.vehiclesNear(x + a * sin, z - a * cos, 30);
    for (const v of [...kerb, ...parked]) all.set(v.id, [(v.x - x) * sin - (v.z - z) * cos, (v.x - x) * cos + (v.z - z) * sin, v.id, v.model, v.halfWidth]);
  }
  return [...all.values()].filter(([, across]) => Math.abs(across) < 9).sort((p, q) => p[0] - q[0]);
}, { ...lineOf(ROAD), from, to });
/**
 * The cars at the curb of the test road that stand alone, from the south: with `before` metres of free curb before them and `behind` metres
 * behind them, else the player hits another one first, or pushes a whole row.
 */
export async function aloneAtCurb(s, { before = 26, behind = 18 } = {}) {
  const all = new Map();
  for (const from of [1450, 1750]) {
    await place(s, from);
    // (a street's cars come in while the player is near: the same number three times, with nothing left to load, is all of them)
    for (let n = 0, last = -1, same = 0; n < 60 && same < 2; n++) {
      await s.pass(1.5);
      const now = await atCurb(s, from - 60, from + 300), settled = await s.eval(() => Boolean(window.__waterfront.info().cityLoad?.settled));
      same = settled && now.length && now.length === last ? same + 1 : 0; last = now.length;
      for (const car of now) all.set(car[2], car);
    }
  }
  const list = [...all.values()].sort((p, q) => p[0] - q[0]);
  return list.filter(([a, b]) => a > 1420 && a < 2020 && !list.some(([p, q]) => b * q > 0 && Math.abs(p - a) > 1 && p > a - before && p < a + behind));
}
