// What a wild animal does to the player's car: one shove, taken at the next tick of the car's step (main.js). Pure.
import { startTumble } from '../suspension.mjs';

/** The most one kick gives: m/s along the ground, m/s up, rad/s of roll. The car flies, lands and drives on. */
export const MOST = Object.freeze({ along: 22, up: 8, roll: 4 });
const cap = (v, m) => Math.max(-m, Math.min(m, Number.isFinite(v) ? v : 0));

/**
 * k = { x, z: m/s added over the ground (game axes), up: m/s, roll: rad/s (0: the car stays level), hold: the share of
 * the car's own speed it keeps (1) }. Returns { car, suspension }.
 */
export function applyKick(car, suspension, k) {
  if (!k || !car || !suspension) return { car, suspension };
  const s = Math.sin(car.heading), c = Math.cos(car.heading), n = Math.hypot(k.x ?? 0, k.z ?? 0), f = n > MOST.along ? MOST.along / n : 1;
  const x = cap(k.x, 1e3) * f, z = cap(k.z, 1e3) * f, hold = Math.max(0, Math.min(1, k.hold ?? 1)), up = Math.max(0, cap(k.up, MOST.up));
  const next = { ...car, speed: car.speed * hold + x * s - z * c, lateral: (car.lateral ?? 0) * hold + x * c + z * s };
  if (up > 0) Object.assign(next, { vy: Math.max(car.vy ?? 0, up), y: (car.y ?? 0) + 0.05, grounded: false });
  const roll = cap(k.roll, MOST.roll);
  return { car: next, suspension: roll && !suspension.tumble ? startTumble(suspension, { axis: 'roll', angle: suspension.roll ?? 0, rate: roll }) : suspension };
}

/** Nothing heavier than this is pushed (kg): a streetcar stays on its rails. */
const HEAVY = 5000;
/**
 * A foot on the cars that stand there, as the contacts their own step takes (src/sim/car.ts bodyAfter).
 * p = { x, z, r, dx, dz: the way it goes, v: m/s given }; things: the circles near it (main.js nearbyObjects).
 */
export function pushContacts(p, things) {
  const out = [], seen = new Set();
  for (const o of things) {
    const b = o.body;
    if (!b || o.person || seen.has(b.key) || b.mass > HEAVY || Math.hypot(o.x - p.x, o.z - p.z) > o.r + p.r) continue;
    seen.add(b.key);
    // (away from the foot, and along with it)
    let x = b.x - p.x + p.dx * 1.2, z = b.z - p.z + p.dz * 1.2;
    const n = Math.hypot(x, z) || 1, v = Math.min(9, p.v);
    x /= n; z /= n;
    out.push({ key: b.key, j: v * b.mass, nx: -x, nz: -z, jt: 0, tx: z, tz: -x, x: p.x, z: p.z, speed: v });
  }
  return out;
}
