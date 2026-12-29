// Cars let loose from a race: a rival's car hit by a rocket, or in a big crash, belongs to the physics (waterfront/race/rockets)
// until it is settled. Here is the bookkeeping, pure; index.js is its race. While a car is loose:
//  - its driver does not drive it and the race neither steps it nor draws it: the physics moves it (placeLoose) and its root;
//  - the other cars see it where it was last placed and steer round it, and what they do to it is the physics' to work out;
//  - it keeps its counted metre, so it falls down the order as the others pass.
// settle(key, 'back'): its driver has it again, on the course where it was hit. settle(key, 'out'): it is out of the race,
// behind every car still running. Its wreck stays in the way where it was last placed, until placeLoose(key, null).

/** The body of a race car (src/sim/car.ts CAR): half its size (m) and its mass (kg). */
export const BODY = Object.freeze({ half: Object.freeze({ x: .95, y: .75, z: 2.2 }), mass: 1400 });

/** Nobody is loose: key -> { how, state: 'loose' | 'out', at: the last { x, y, z, vx, vz, heading }, or null for a car off the road }. */
export const createLoose = () => new Map();

/** Where a race car's own state puts it: { x, y, z, vx, vz, heading }. */
export function poseOf(car) {
  const s = Math.sin(car.heading), c = Math.cos(car.heading), v = car.speed ?? 0, l = car.lateral ?? 0;
  return { x: car.x, y: car.y ?? 0, z: car.z, vx: s * v + c * l, vz: -c * v + s * l, heading: car.heading };
}

/** The car state of a loose car at `at`: what the others' drivers read (carView): its speed along and across its heading. */
export function carAt(car, at) {
  const s = Math.sin(at.heading), c = Math.cos(at.heading);
  return { ...car, x: at.x, y: at.y ?? car.y, z: at.z, heading: at.heading, speed: s * at.vx - c * at.vz, lateral: c * at.vx + s * at.vz, yawRate: 0 };
}

/** Let `key` go. False when it is loose or out already. */
export function letGo(loose, key, car, how = 'crash') {
  if (loose.has(key)) return false;
  loose.set(key, { how, state: 'loose', at: poseOf(car) });
  return true;
}

/** Where the physics has the car now; null takes a wreck off the road. */
export function place(loose, key, at) {
  const it = loose.get(key);
  if (!it) return false;
  const finite = at && [at.x, at.z, at.heading].every(Number.isFinite);
  if (at && !finite) return false;
  it.at = at ? { x: at.x, y: at.y, z: at.z, vx: at.vx || 0, vz: at.vz || 0, heading: at.heading } : null;
  return true;
}

/** The race's word on a rival: what stepRivals does with it. Nothing for a car its driver has. */
export function looseItem(loose, it) {
  const l = loose.get(it.key);
  if (!l) return it;
  return l.at ? { ...it, loose: true, d: { ...it.d, prev: it.d.car, car: carAt(it.d.car, l.at) } } : { ...it, out: true };
}

/** The order's entry of a car: one that is out counts no metre more, and stands behind every running car. */
export const isOut = (loose, key) => loose.get(key)?.state === 'out';

/**
 * Where a car a rocket flipped races on from (owner, 2026-12-28: someone you shoot "shouldn't respawn right
 * there"). Not on the spot it was hit: REJOIN.back m behind it, and when the player is near, REJOIN.clear m behind
 * him too, so it comes back out of sight behind him. A crash keeps its own place (where it was hit). Course metres.
 */
export const REJOIN = Object.freeze({ back: 40, clear: 50, near: 150, least: 24 });
export function rejoinAt(best, playerBest, how = 'crash') {
  if (how !== 'rocket') return Math.max(REJOIN.least, best);
  let s = best - REJOIN.back;
  if (Number.isFinite(playerBest) && Math.abs(best - playerBest) < REJOIN.near) s = Math.min(s, playerBest - REJOIN.clear);
  return Math.max(REJOIN.least, Math.min(best, s));
}
