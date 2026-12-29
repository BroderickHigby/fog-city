// Riders in the green bike lane of the northbound Embarcadero (street-repairs/paint.mjs paints it): one way, at the
// lane's own line, straight on over the junction mouths where the paint stops. They slow for what stands ahead of them and
// ride up onto the sidewalk when the player's car comes into the lane, so a car never touches one.
import { northboundBikeLane } from '../street-repairs/paint.mjs';

/** One rider for this many metres of lane. */
const EVERY_M = 62;
/** Longest gap (m) between two painted pieces that a rider crosses: a junction mouth. */
const GAP_M = 90;
/** How far (m) a rider moves to the right to let a car by, and how long before the car is there (s). */
const DODGE_M = 2.5, WARN_S = 1.7;

/** { length, at(s, right) }: the longest line through the painted pieces, or null when there is no lane. */
export function makeBikeLane(segments) {
  const pieces = northboundBikeLane(segments).stripes.filter((q) => q.kind === 'bike');
  const lines = [];
  for (const { a, b } of pieces) {
    const line = lines.at(-1), end = line?.at(-1);
    const gap = end ? Math.hypot(a[0] - end[0], a[1] - end[1]) : Infinity;
    if (gap > GAP_M) { lines.push([a, b]); continue; }
    if (gap > 0.5) line.push(a);
    line.push(b);
  }
  const lengthOf = (line) => line.slice(1).reduce((t, p, i) => t + Math.hypot(p[0] - line[i][0], p[1] - line[i][1]), 0);
  const points = lines.sort((p, q) => lengthOf(q) - lengthOf(p))[0];
  if (!points) return null;
  const at = [0];
  for (let i = 1; i < points.length; i++) at.push(at[i - 1] + Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]));
  const length = at.at(-1);
  function spot(s) {
    let lo = 0, hi = points.length - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (at[m] <= s) lo = m; else hi = m; }
    const t = Math.max(0, Math.min(1, (s - at[lo]) / (at[hi] - at[lo] || 1)));
    return [points[lo][0] + (points[hi][0] - points[lo][0]) * t, points[lo][1] + (points[hi][1] - points[lo][1]) * t];
  }
  return {
    length,
    at(s, right = 0) {
      // (the direction over 6 m, so that a rider leans through a bend instead of turning on its corner)
      const [x, z] = spot(s), a = spot(Math.max(0, s - 3)), b = spot(Math.min(length, s + 3));
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, tx = (b[0] - a[0]) / l, tz = (b[1] - a[1]) / l;
      return { x: x - tz * right, z: z + tx * right, heading: Math.atan2(tx, -tz) };
    },
  };
}

export function createLaneRiders(lane) {
  const n = Math.floor(lane.length / EVERY_M);
  return Array.from({ length: n }, (_, i) => {
    // (uneven gaps: some ride in twos)
    const travel = (i + ((i * 7) % 5) * 0.17) * EVERY_M, cruise = 4.6 + ((i * 7) % 11) * 0.24;
    return { id: 100 + i, lane: true, travel, cruise, speed: cruise, phase: i * 2.3, roll: 0, aside: 0, ...lane.at(travel) };
  });
}

/** True when the car, as it moves now, comes within a bicycle's reach of the rider in the next moments. */
export function carComes(rider, car) {
  const dx = rider.x - car.x, dz = rider.z - car.z;
  if (dx * dx + dz * dz > 60 * 60) return false;
  const v = car.speed ?? 0, drift = car.lateral ?? 0;
  const vx = Math.sin(car.heading) * v + Math.cos(car.heading) * drift - Math.sin(rider.heading) * rider.speed, vz = -Math.cos(car.heading) * v + Math.sin(car.heading) * drift + Math.cos(rider.heading) * rider.speed;
  const t = Math.max(0, Math.min(WARN_S, (dx * vx + dz * vz) / (vx * vx + vz * vz || 1)));
  const gx = dx - vx * t, gz = dz - vz * t, sin = Math.sin(car.heading), cos = Math.cos(car.heading);
  return Math.abs(gx * sin - gz * cos) < 3.6 && Math.abs(gx * cos + gz * sin) < 1.75;
}

/** One rider, `dt` seconds on. `safe` is the speed the way ahead allows (motion.mjs riderSpeed); `seen` keeps the end of the lane honest. */
export function stepLaneRider(lane, rider, dt, { car, safe, seen }) {
  if (car && carComes(rider, car)) rider.wary = 1.2;
  rider.wary = Math.max(0, (rider.wary ?? 0) - dt);
  const goal = rider.wary > 0 ? 1 : 0;
  rider.aside += Math.sign(goal - rider.aside) * Math.min(Math.abs(goal - rider.aside), dt * (goal ? 2.6 : 0.8));
  const left = lane.length - rider.travel, want = Math.min(safe, seen ? Math.sqrt(2 * 1.6 * Math.max(0, left - 1)) : rider.cruise);
  rider.speed += Math.sign(want - rider.speed) * Math.min(Math.abs(want - rider.speed), dt * (want < rider.speed ? 3.6 : 1.2));
  const distance = rider.speed * dt;
  rider.travel += distance;
  // (off at the end of the lane and on again at its start, where nobody looks)
  if (!seen && rider.travel >= lane.length - 2) rider.travel = 0;
  rider.phase -= distance * (rider.id % 2 ? 1.13 : 0.99);
  rider.roll -= distance / 0.345;
  const ease = rider.aside * rider.aside * (3 - 2 * rider.aside);
  Object.assign(rider, lane.at(rider.travel, DODGE_M * ease));
  if (goal && rider.aside < 1) rider.heading += 0.35 * Math.sin(Math.PI * rider.aside);
  rider.up = ease;
  return rider;
}
