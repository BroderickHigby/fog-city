// The Wharf loop service (pure, plain JSON state, fixed ticks). Each car takes the lowest of: its top speed, the
// curve speed, a braking curve to its next stop, to the car ahead (SERVICE.gap) and to anything on its rails ahead
// (SERVICE.short metres short). At a stop it dwells with its doors open; at Jones & Beach it lays over longer.
// held(x, z): true where a race holds the street (race/rail-hold.mjs): a car stops short of it. A car that is already
// on the held street when the hold begins goes off the street (`away`: not drawn, not solid) until the hold ends: the
// opening race and the Wharf sprint run on Jefferson and Beach, and a car dwelling at a stop there would block them.
import { SERVICE } from './site.mjs';
import { pathAt, ahead, bendAt } from './route.mjs';
import { SPEC } from '../streetcar/layout.mjs';

export const HALF = SPEC.car.length / 2, HW = SPEC.car.width / 2;

export function initialState(path, cars = 2) {
  return { tick: 0, cars: Array.from({ length: cars }, (_, i) => ({ id: 'wharf-' + (i + 1), s: (i * path.length) / cars + 20, v: 0, mode: 'run', t: 0, door: 0, last: -1 })) };
}

const brakeTo = (d, v1 = 0) => Math.sqrt(Math.max(0, v1 * v1 + 2 * SERVICE.brake * Math.max(0, d)));

/** Metres from the car's nose to the first obstacle on its rails within reach (Infinity if none). */
export function obstacleAhead(path, s, obstacles) {
  let best = Infinity;
  for (const o of obstacles) {
    if (Math.abs(o.x - pathAt(path, s).x) > SERVICE.reach + 20 || Math.abs(o.z - pathAt(path, s).z) > SERVICE.reach + 20) continue;
    for (let d = 0; d <= SERVICE.reach; d += 1) {
      const p = pathAt(path, s + HALF + d), side = Math.abs((o.x - p.x) * -p.tz + (o.z - p.z) * p.tx), along = (o.x - p.x) * p.tx + (o.z - p.z) * p.tz;
      if (Math.abs(along) <= 0.5 && side < SERVICE.laneHalf + (o.r ?? 1)) { best = Math.min(best, d); break; }
    }
  }
  return best;
}

function inHold(path, s, held) {
  for (let d = -HALF; d <= HALF; d += HALF / 3) { const p = pathAt(path, s + d); if (held(p.x, p.z)) return true; }
  return false;
}
function heldAhead(path, s, held) {
  for (let d = 0; d <= SERVICE.reach; d += 3) { const p = pathAt(path, s + HALF + d); if (held(p.x, p.z)) return d; }
  return Infinity;
}

/** One fixed tick. obstacles: [{ x, z, r }] (vehicles, people) near the rails. */
export function stepService(path, state, { dt = 1 / 60, obstacles = [], held = null } = {}) {
  const S = SERVICE, L = path.length;
  const cars = state.cars.map((c) => ({ ...c }));
  for (const car of cars) {
    if (car.away) { if (held && inHold(path, car.s, held)) continue; car.away = false; car.mode = 'run'; car.v = 0; car.door = 0; }
    if (held && inHold(path, car.s, held)) { car.away = true; car.v = 0; car.mode = 'run'; car.door = 0; continue; }
    if (car.mode === 'dwell') {
      car.t -= dt;
      const total = car.last === 1 ? S.layover : S.dwell;
      const open = Math.min(1, (total - car.t) / 1.5, car.t / 1.5);
      car.door = Math.max(0, Math.min(1, open));
      if (car.t <= 0) { car.mode = 'run'; car.door = 0; car.t = 0; }
      continue;
    }
    let limit = bendAt(path, car.s + HALF * 0.6) > 0.02 || bendAt(path, car.s) > 0.02 ? S.corner : S.top;
    // the next stop
    let stopD = Infinity, stopIndex = -1;
    path.stops.forEach((st, i) => { if (i === car.last) return; const d = ahead(path, car.s, st.s); if (d < stopD) { stopD = d; stopIndex = i; } });
    limit = Math.min(limit, brakeTo(stopD));
    // the car ahead
    for (const o of cars) if (o !== car && !o.away) { const d = ahead(path, car.s, o.s); limit = Math.min(limit, brakeTo(d - S.gap)); }
    const ob = obstacleAhead(path, car.s, obstacles);
    if (ob < Infinity) limit = Math.min(limit, brakeTo(ob - S.short));
    if (held) { const h = heldAhead(path, car.s, held); if (h < Infinity) limit = Math.min(limit, brakeTo(h - S.short)); }
    const dv = limit - car.v;
    car.v = Math.max(0, dv > 0 ? Math.min(limit, car.v + S.accel * dt) : Math.max(limit, car.v - S.brake * 1.6 * dt));
    car.s = (((car.s + car.v * dt) % L) + L) % L;
    if (stopD < 0.35 && car.v < 0.3) { car.v = 0; car.mode = 'dwell'; car.last = stopIndex; car.t = stopIndex === 1 ? S.layover : S.dwell; }
  }
  return { tick: state.tick + 1, cars };
}

/** Body pose of a car on its trucks (the centre sits inside the curve, as on the real cars). */
export function carPose(path, car, railTop) {
  const T = SPEC.car.truckCentres / 2, f = pathAt(path, car.s + T), r = pathAt(path, car.s - T);
  const dx = f.x - r.x, dz = f.z - r.z, l = Math.hypot(dx, dz) || 1, tx = dx / l, tz = dz / l;
  const yf = railTop(f.x, f.z), yr = railTop(r.x, r.z);
  return { x: (f.x + r.x) / 2, z: (f.z + r.z) / 2, y: (yf + yr) / 2, tx, tz, heading: Math.atan2(tx, -tz), pitch: Math.atan2(yf - yr, l) };
}
