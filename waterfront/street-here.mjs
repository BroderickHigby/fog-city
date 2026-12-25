// The street the player is on and the next one that crosses it (owner, 2026-12-24: "I don't have what street I'm coming up
// on"). The map card shows both, on every drive. Pure: roads are { kind, name, width, points: [[x, z], ...] }.

import { UNNAMED } from './streets-driven/blocks.mjs';

const REACH = 140; // m ahead: about a block
/** A street with a name of its own. (The city's road file calls a lane without one "Unnamed 42".) */
export const named = (road) => road.kind === 'road' && Boolean(road.name) && !UNNAMED.test(road.name);
// (Fort Point and Marine Drive pass beneath the elevated US-101 approach)
const overhead = (road, car) => car.x < -6650 && car.x > -7600 && car.z < -1180 && car.z > -1900 && car.y < 24
  && /(?:hwy|highway|us)[ -]?101|golden gate bridge/i.test(road.name);

// (a freeway ramp is no cross street: nobody finds the way by "I-80 W Off Ramp")
const ramp = (road) => /\b(?:on|off)[ -]?ramp\b/i.test(road.name);

/** The name of the street under the car, or null. On a corner the street the car points along wins over the one it crosses. */
export function streetHere(roads, car) {
  const fx = Math.sin(car.heading), fz = -Math.cos(car.heading);
  let best = Infinity, name = null;
  for (const road of roads) {
    if (!named(road) || overhead(road, car)) continue;
    for (let i = 1; i < road.points.length; i++) {
      const [x, z] = road.points[i - 1], dx = road.points[i][0] - x, dz = road.points[i][1] - z, length = Math.hypot(dx, dz);
      if (!length) continue;
      const t = Math.max(0, Math.min(1, ((car.x - x) * dx + (car.z - z) * dz) / (length * length)));
      const off = Math.hypot(x + t * dx - car.x, z + t * dz - car.z);
      if (off > road.width * .5 + 6) continue;
      const score = off + 14 * (1 - Math.abs(fx * dx + fz * dz) / length);
      if (score < best) { best = score; name = road.name; }
    }
  }
  return name;
}

/** The next street that crosses the car's way: { name, metres } or null. here: the street the car is on. */
export function streetAhead(roads, car, here = null, reach = REACH) {
  const fx = Math.sin(car.heading), fz = -Math.cos(car.heading);
  let next = null;
  for (const road of roads) {
    if (!named(road) || road.name === here || ramp(road) || overhead(road, car)) continue;
    for (let i = 1; i < road.points.length; i++) {
      const ax = road.points[i - 1][0] - car.x, az = road.points[i - 1][1] - car.z, bx = road.points[i][0] - car.x, bz = road.points[i][1] - car.z;
      const dx = bx - ax, dz = bz - az, cross = fx * dz - fz * dx, length = Math.hypot(dx, dz);
      // (a street that runs along with this one is no crossing)
      if (!length || Math.abs(cross) < length * .4) continue;
      const metres = (ax * dz - az * dx) / cross, along = (ax * fz - az * fx) / cross;
      // (a street that ends at the near curb of this one still counts)
      const slack = 10 / length;
      if (along < -slack || along > 1 + slack || metres < road.width * .5 || metres > reach) continue;
      if (!next || metres < next.metres) next = { name: road.name, metres };
    }
  }
  return next;
}
