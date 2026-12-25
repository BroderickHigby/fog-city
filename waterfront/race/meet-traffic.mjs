// The street's own cars in a race of a big field (rival-driver.mjs MEET): a rival brakes for one of them as he does for a slower
// racer. (2026-12-25: in the running game four of four flips of a wharf race were into a street car; the cars of the race
// were all he braked for, and a street car came to him as circles to go round, at 100 mph.) Pure.
import { CAR } from '../../src/sim/car.ts';

/** `spare`: room kept beside a street car (m); `lead`: it goes on across the street this long (s); `stop`: braking (m/s^2). */
export const STREET_CAR = Object.freeze({ ahead: 110, closing: 3, seconds: 5, lead: 1.2, spare: .3, stop: 8 });

/** The street cars among `obstacles` (circles with a body), once each. */
export function streetCars(obstacles) {
  const seen = new Map();
  for (const q of obstacles ?? []) if (q.body?.box && !q.dax && !q.person && !seen.has(q.body.key)) seen.set(q.body.key, q.body);
  return [...seen.values()];
}

/** The speed (m/s) at which he does not run into a street car on the way to his `lane`; `across`: how fast he moves over (m/s). */
export function streetCap(near, { route, obstacles }, v, lane, across) {
  const K = STREET_CAR;
  let cap = Infinity;
  if (v < K.closing) return cap;
  const here = route.at(near.s, near.d);
  for (const b of streetCars(obstacles)) {
    const dx = b.x - here.x, dz = b.z - here.z;
    if (dx * dx + dz * dz > K.ahead ** 2) continue;
    const at = route.nearest(b.x, b.z, near.s), ds = at.s - near.s;
    if (!(ds > 0 && ds < K.ahead + 20) || at.dist > route.street(at.s).width / 2 + 8) continue;
    const { heading } = route.at(at.s), fx = Math.sin(heading), fz = -Math.cos(heading);
    const along = (b.vx ?? 0) * fx + (b.vz ?? 0) * fz, side = -(b.vx ?? 0) * fz + (b.vz ?? 0) * fx, closing = v - along;
    if (closing < K.closing) continue;
    // (its reach along and across the street: it may stand or drive across it)
    const turn = b.box.heading - heading, c = Math.abs(Math.cos(turn)), n = Math.abs(Math.sin(turn));
    const long = b.box.hl * c + b.box.hw * n, wide = b.box.hw * c + b.box.hl * n;
    const gap = Math.max(0, ds - CAR.halfLength - long), t = gap / closing;
    if (t > K.seconds) continue;
    const his = at.d + side * Math.min(t, K.lead), reach = across * t, mine = near.d + Math.max(-reach, Math.min(reach, lane - near.d));
    if (Math.abs(mine - his) > CAR.halfWidth + wide + K.spare) continue;
    const bv = Math.max(0, along), room = gap + Math.min(0, along) * t - 1.5 - (route.air?.(near.s, at.s) ?? 0);
    cap = Math.min(cap, Math.sqrt(bv * bv + 2 * K.stop * Math.max(0, room)));
  }
  return cap;
}

const KEPT = new WeakMap(), wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
/**
 * The stretches [from, to] (route metres) at the start and round every sharp turn of a course that cars of the street leave for a race of a big field: one car
 * that stood just before or after a turn shut half the street, and the field queued behind it for 5 to 11 s (18th St, Filbert St, 2026-12-25).
 */
export function turnsKept(route, from, to) {
  if (KEPT.has(route)) return KEPT.get(route);
  const K = TURNS, out = [];
  for (let s = from; s < to; s += K.step) {
    if (Math.abs(wrap(route.at(s + K.reach).heading - route.at(s - K.reach).heading)) < K.sharp) continue;
    const last = out.at(-1);
    if (last && s - K.before <= last[1]) last[1] = s + K.after; else out.push([s - K.before, s + K.after]);
  }
  // (and the first `start` m, on to the end of a turn that begins there: ten cars side by side at 110 mph met the first street car, and
  // 9 of 14 flips of Russian Hill were there)
  let end = from + K.start;
  while (out.length && out[0][0] <= end) end = Math.max(end, out.shift()[1]);
  out.unshift([from, end]);
  KEPT.set(route, out);
  return out;
}
export const TURNS = Object.freeze({ step: 5, reach: 12, sharp: .9, before: 60, after: 50, start: 700 });
