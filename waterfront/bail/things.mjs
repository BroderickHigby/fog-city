// What stands around a loose body, from the game's own obstacle circles: { key, x, z, r or box: { heading, hl, hw }, y, top }.
import { CAR } from '../../src/sim/car.ts';

export const G = 9.81;

/** How far a point is from a thing's side in plan (m, negative inside). */
export function gapTo(thing, x, z) {
  const dx = x - thing.x, dz = z - thing.z;
  if (!thing.box) return Math.hypot(dx, dz) - thing.r;
  const s = Math.sin(thing.box.heading), c = -Math.cos(thing.box.heading);
  const a = Math.abs(dx * s + dz * c) - thing.box.hl, b = Math.abs(-dx * c + dz * s) - thing.box.hw;
  return a > 0 && b > 0 ? Math.hypot(a, b) : Math.max(a, b);
}

/**
 * The floor under a driver who tumbles, as (x, z, y): what a walker stands on there, or the street as the tires have it
 * (sidewalks, piers), whichever is higher. level(x, z, y, ground) is the road at height `y` where a road passes over or
 * under another place (highway/index.mjs): in a tunnel the ground is the hill over the driver's head, so the road counts.
 */
export function floorUnder({ walk, ground, tires, level }) {
  return (x, z, y) => {
    const g = ground(x, z), road = level(x, z, y, g);
    return Math.max(walk(x, z, y), road === g ? g + tires(x, z) : road);
  };
}

/** The game's obstacle circles near a point as things a body can meet. */
export function thingsFrom(circles, y, car = null) {
  const out = [], seen = new Set();
  if (car) out.push({ key: 'taxi', x: car.x, z: car.z, y: car.y, top: car.y + CAR.bodyHeight, vx: 0, vz: 0, box: { heading: car.heading, hl: CAR.halfLength, hw: CAR.halfWidth } });
  for (const c of circles) {
    const b = c.body;
    if (b?.box) {
      if (seen.has(b.key)) continue;
      seen.add(b.key);
      const floor = b.y ?? y;
      out.push({ key: b.key, x: b.x, z: b.z, y: floor, top: floor + (b.height ?? 1.5), vx: b.vx || 0, vz: b.vz || 0, box: b.box });
    } else out.push({ key: 'c' + c.x.toFixed(1) + ',' + c.z.toFixed(1), x: c.x, z: c.z, r: c.r, y: undefined, top: y + 1.8, vx: 0, vz: 0, person: Boolean(c.person), quiet: true });
  }
  return out;
}
