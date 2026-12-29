// The cars that stand at the right curb of a test street (car-numbers.mjs WIDE and OPEN), for the robots that drive into one of them. (At the
// left curb of WIDE the traffic comes the other way.)
import { WIDE, lineOf, place } from './car-numbers.mjs';

/** The middles of the stretches, 360 m long, in which the robots look for such cars on the wide street (m from its start). */
const STRETCHES = [260, 600, 1480];

/** The cars at the street's right curb from `from` to `to` metres, [along, across, id, model, half width], from its start. (The game looks 30 m far for them.) */
export const atCurb = (s, from, to, road = WIDE) => s.eval(({ x, z, heading, from, to }) => {
  const sin = Math.sin(heading), cos = Math.cos(heading), all = new Map();
  for (let a = from; a <= to; a += 40) {
    const { kerb, parked } = window.__waterfront.vehiclesNear(x + a * sin, z - a * cos, 30);
    for (const v of [...kerb, ...parked]) all.set(v.id, [(v.x - x) * sin - (v.z - z) * cos, (v.x - x) * cos + (v.z - z) * sin, v.id, v.model, v.halfWidth]);
  }
  return [...all.values()].filter(([, across]) => across > 0 && across < 9).sort((p, q) => p[0] - q[0]);
}, { ...lineOf(road), from, to });
/**
 * The cars at that curb that stand alone, from the start of the street: with `before` metres of free curb before them and `behind` metres
 * behind them, else the player hits another one first, or pushes a whole row.
 */
export async function aloneAtCurb(s, { before = 26, behind = 18, road = WIDE, stretches = STRETCHES } = {}) {
  const all = new Map();
  for (const from of stretches) {
    await place(s, from, 0, 0, 0, road);
    // (a street's cars come in while the player is near: the same number three times, with nothing left to load, is all of them)
    for (let n = 0, last = -1, same = 0; n < 60 && same < 2; n++) {
      await s.pass(1.5);
      const now = await atCurb(s, from - 180, from + 180, road), settled = await s.eval(() => Boolean(window.__waterfront.info().cityLoad?.settled));
      same = settled && now.length && now.length === last ? same + 1 : 0; last = now.length;
      for (const car of now) all.set(car[2], car);
    }
  }
  const list = [...all.values()].sort((p, q) => p[0] - q[0]);
  // (at the ends of a stretch nobody knows the next car)
  return list.filter(([a]) => stretches.some((from) => a > from - 180 + before && a < from + 180 - behind) && !list.some(([p]) => Math.abs(p - a) > 1 && p > a - before && p < a + behind));
}
