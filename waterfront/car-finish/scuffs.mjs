// Where the player's car was touched, and the marks it leaves in the paint. Pure: no three.js, no DOM, no
// clock. Render side only: nothing here feeds the sim, the fare or the physics.
//
// A hit is read from the car's own state (hits on walls and posts have no contact point): the way its
// velocity jumped in the tick is the way it was pushed, so the touched side is the opposite one.

/** Half width, half length of the body, and the band of heights a mark sits in (m, car frame: x right, z back). */
export const BODY = Object.freeze({ hw: .96, hl: 2.25, low: .42, high: .74 });
/** m/s closing: under `from` nothing shows; at `full` the paint is gone. */
export const SCUFF = Object.freeze({ from: 1.5, full: 9, least: .35, near: .7, jump: 12 });

const worldVelocity = (c) => {
  const s = Math.sin(c.heading), k = Math.cos(c.heading), v = c.speed ?? 0, l = c.lateral ?? 0;
  return [s * v + k * l, -k * v + s * l];
};

/** The place on the body (car frame) that faces the push (px, pz: world, the way the car was pushed). */
export function touchPoint(heading, px, pz) {
  const s = Math.sin(heading), k = Math.cos(heading);
  // toward the thing it met, in the car's frame
  const right = -(px * k + pz * s), forward = -(px * s - pz * k);
  const n = Math.hypot(right, forward);
  if (n < 1e-6) return null;
  const t = Math.min(BODY.hw / Math.max(1e-6, Math.abs(right / n)), BODY.hl / Math.max(1e-6, Math.abs(forward / n)));
  return { x: right / n * t, z: -forward / n * t };
}

/** One tick: the hit on the car since `before`, or null. Returns { x, z, speed, side } in the car frame. */
export function hitBetween(before, car) {
  if (!before || car.sinceContact !== 0 || !((car.impactSpeed ?? 0) > 1)) return null;
  const a = worldVelocity(before), b = worldVelocity(car);
  const at = touchPoint(car.heading, b[0] - a[0], b[1] - a[1]);
  if (!at) return null;
  return { ...at, speed: car.impactSpeed, side: Math.sign(at.x) || 1 };
}

export function createScuffs(most = 6) { return { list: [], most, n: 0, at: null }; }

/** Mark the paint for a hit. A second hit near an old mark makes that one worse; over `most` the oldest goes. */
export function addScuff(sc, hit) {
  if (!hit || hit.speed < SCUFF.from) return false;
  const w = SCUFF.least + (1 - SCUFF.least) * Math.min(1, (hit.speed - SCUFF.from) / (SCUFF.full - SCUFF.from));
  const old = sc.list.find((k) => Math.hypot(k.x - hit.x, k.z - hit.z) < SCUFF.near);
  if (old) { old.w = Math.min(1, Math.max(old.w, w) + .08); return true; }
  const v = Math.sin(++sc.n * 12.9898) * 43758.5453;
  sc.list.push({ x: hit.x, y: BODY.low + (BODY.high - BODY.low) * (v - Math.floor(v)), z: hit.z, w });
  if (sc.list.length > sc.most) sc.list.shift();
  return true;
}

/** The car moved: put somewhere else (a recovery, a new start), it comes back clean. Returns true when wiped. */
export function followCar(sc, car) {
  const moved = sc.at && Math.hypot(car.x - sc.at.x, car.z - sc.at.z) > SCUFF.jump;
  sc.at = { x: car.x, z: car.z };
  if (!moved || !sc.list.length) return false;
  sc.list.length = 0;
  return true;
}
