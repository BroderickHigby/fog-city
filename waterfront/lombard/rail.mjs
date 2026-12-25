// The edge of the crooked block guides a car. The lane is 5.2 m wide with bends of 5 m, and its hedges are walls to a car:
// a touch at 15 mph stopped it dead, nose in the hedge (races down the block, owner 2026-12-25: "make it so you actually
// have to go down Lombard Street"). Within `RAIL.free` m of the middle nothing changes. Past it the car is eased back in and
// its nose is turned along the lane, and a touch of the hedge costs only the speed that went into it. Pure.
import { CENTRE, LENGTH, toUV, headingOf } from './site.mjs';

export const RAIL = Object.freeze({ free: .7, ease: 2.6, most: 3.2, turn: 2.6, from: 2, past: 3.2, touch: .97, ends: 9 });
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
// (one bin for each metre along the block: the middle line's points that lie near it)
const BINS = [];
CENTRE.forEach((p, i) => { for (let b = Math.floor(p.u) - 4; b <= Math.floor(p.u) + 4; b++) if (b >= 0) (BINS[b] ??= []).push(i); });

/** Where (x, z) lies in the lane: { off (m from its middle, right of the way down positive), heading (the way down) }, or null outside the block. */
export function inBlock(x, z) {
  const [u, v] = toUV(x, z);
  if (!(u > RAIL.ends && u < LENGTH - RAIL.ends)) return null;
  let best = null, least = Infinity;
  for (const i of BINS[Math.floor(u)] ?? []) { const p = CENTRE[i], d = (p.u - u) ** 2 + (p.v - v) ** 2; if (d < least) { least = d; best = i; } }
  if (best === null || least > RAIL.past ** 2) return null;
  const a = CENTRE[Math.max(0, best - 1)], b = CENTRE[Math.min(CENTRE.length - 1, best + 1)], du = b.u - a.u, dv = b.v - a.v, len = Math.hypot(du, dv) || 1;
  // (v runs north, and the way down is east: right of it is south)
  return { off: ((v - CENTRE[best].v) * -du + (u - CENTRE[best].u) * dv) / len, heading: headingOf(du, dv) };
}

/** One tick of the edge's guidance on a car that has just moved; `before` is the car a tick ago. */
export function alongRail(before, car, dt) {
  const v = Math.abs(car.speed);
  if (car.grounded === false || Math.max(v, Math.abs(before.speed)) < RAIL.from) return car;
  const at = inBlock(car.x, car.z);
  if (!at) return car;
  const over = Math.abs(at.off) - RAIL.free;
  if (over <= 0) return car;
  // (the lane's heading the way the car faces: up the block too)
  const way = Math.abs(wrap(at.heading - before.heading)) > Math.PI / 2 ? wrap(at.heading + Math.PI) : at.heading;
  const side = Math.sign(at.off) * (way === at.heading ? 1 : -1), nose = wrap(car.heading - way), rx = Math.cos(way), rz = Math.sin(way);
  const next = { ...car };
  const back = Math.min(RAIL.most, RAIL.ease * over) * dt * -side;
  next.x += rx * back; next.z += rz * back;
  if (nose * side * Math.sign(before.speed || 1) > -.1) next.heading = car.heading - side * Math.min(Math.abs(nose) + .1, RAIL.turn * Math.min(1, over) * dt);
  if (car.sinceContact === 0 && v < Math.abs(before.speed)) {
    const kept = before.speed * Math.cos(wrap(before.heading - way)) * RAIL.touch;
    if (Math.abs(kept) > v) { next.speed = kept; next.lateral = 0; }
  }
  return next;
}
