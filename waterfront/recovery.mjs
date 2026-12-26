import { CAR } from '../src/sim/car.ts';
import { boxBlocked } from '../src/sim/collide.ts';
import { isDispatchStreet } from './city-dispatch.mjs';
import { groundWater, circleBlockedBand } from '../src/sim/world.ts';

// Find a ground-level lane with space for the body and a short departure.
// The nearest point on each lane bounds its distance so the search stays local
// when possible, even when a stranded car is a long way from a driveable street.
// On a two-way street it is the lane that goes the car's own way: whoever resets drives on, and does not have to turn round first.
export function recoveryPose(car, roads, world, height, nearby) {
  const lanes = [];
  for (const edge of roads.edges) {
    if (!isDispatchStreet(edge)) continue;
    for (let i = 1; i < edge.points.length; i++) {
      let [ax, az] = edge.points[i - 1], [bx, bz] = edge.points[i];
      const length = Math.hypot(bx - ax, bz - az);
      if (length < 8) continue;
      if (!edge.oneway && Number.isFinite(car.heading) && (bx - ax) * Math.sin(car.heading) < (bz - az) * Math.cos(car.heading)) [ax, az, bx, bz] = [bx, bz, ax, az];
      const dx = (bx - ax) / length, dz = (bz - az) / length;
      const x = ax - 1.6 * dz, z = az + 1.6 * dx;
      const s = Math.max(3, Math.min(length - 3, (car.x - x) * dx + (car.z - z) * dz));
      lanes.push({x, z, dx, dz, length, s, distance: Math.hypot(x + dx*s - car.x, z + dz*s - car.z)});
    }
  }
  lanes.sort((a, b) => a.distance - b.distance);
  let best = null, bestDistance = Infinity;
  for (const lane of lanes) {
    if (lane.distance >= bestDistance) break;
    for (const delta of [0, -8, 8, -20, 20]) {
      const s = Math.min(lane.length - 3, Math.max(3, lane.s + delta));
      const x = lane.x + lane.dx*s, z = lane.z + lane.dz*s;
      const distance = Math.hypot(x - car.x, z - car.z);
      if (distance >= bestDistance) continue;
      const y = height(x, z);
      const clear = [-1.4, 0, 1.4, 4, 8].every(along => {
        const px = x + lane.dx*along, pz = z + lane.dz*along, h = height(px, pz);
        return Math.abs(h - y) < .7 + Math.abs(along)*.31 && !groundWater(world, px, pz)
          && !circleBlockedBand(world, px, pz, 1.1, h + .18, h + 1.75)
          && nearby({x:px, y:h, z:pz}).every(o => Math.hypot(o.x - px, o.z - pz) > 1.15 + o.r);
      });
      if (clear) {
        bestDistance = distance;
        best = {x, y, z, heading: Math.atan2(lane.dx, -lane.dz)};
      }
    }
  }
  return best;
}


// A car pushing against a wall may register wheel speed and small collision pushes.
// Track the ground it actually covers while the guide is asking to drive.
export function createTourStallMonitor() {
  let anchor = null, elapsed = 0;
  function reset() { anchor = null; elapsed = 0; }
  return {
    reset,
    step(car, driving, dt) {
      if (!driving || !car.grounded) { reset(); return false; }
      if (!anchor || Math.hypot(car.x - anchor.x, car.z - anchor.z) > 0.85) {
        anchor = { x: car.x, z: car.z };
        elapsed = 0;
      }
      elapsed += dt;
      if (elapsed < 3.5) return false;
      reset();
      return true;
    },
  };
}

/**
 * Ride Along: the cab waits for a traffic car that in turn waits for the cab (it gives way to the cab and
 * cannot back off: a queue stands close behind it). Neither moves again. After `limit` seconds of that the
 * game rescues its own driver as it does from a stall (clearTourLane). Scott St at Beach St, 2026-12-15:
 * the first Ride Along fares from Marina Green stood there with a rider aboard until the shift ran out.
 */
export const STANDOFF_RESCUE_SECONDS = 20;
export function createStandoffMonitor(limit = STANDOFF_RESCUE_SECONDS) {
  let elapsed = 0;
  return {
    reset() { elapsed = 0; },
    /** `waiting`: what the cab waits for (null when it does not, or is not the game's driver); `faced`: a car near it waits for it. */
    step(car, waiting, faced, dt) {
      if (waiting !== 'traffic' || !faced || Math.abs(car.speed) > 0.3) { elapsed = 0; return false; }
      elapsed += dt;
      if (elapsed < limit) return false;
      elapsed = 0;
      return true;
    },
  };
}
/** Is a traffic car within `reach` metres of the cab waiting for it (traffic.mjs: wait 'player')? */
export function facedByTraffic(car, vehicles, reach = 12) {
  return vehicles.some((v) => v.active && !v.taken && v.wait === 'player' && Math.hypot(v.state.x - car.x, v.state.z - car.z) < reach);
}

export function clearTourLane(route, station, stop, world, height, nearby) {
  const end = Math.min(stop?.s ?? route.length, route.length);
  for (const offset of [4, 9, 16, 0, -6, -14]) {
    const s = station + offset;
    if (s < 0 || s + 5 > end) continue;
    const lane = route.lane(s), p = route.at(s, lane), y = height(p.x, p.z);
    const clear = [0, 2.5, 5].every(d => {
      const q = route.at(s + d, lane), h = height(q.x, q.z);
      const box = { ...q, hl: CAR.halfLength, hw: CAR.halfWidth + .12 };
      return Math.abs(h-y) < .45 + .32*d && !groundWater(world,q.x,q.z)
        && !boxBlocked(world,box,h+.18,nearby({...q,y:h}),h+CAR.bodyHeight);
    });
    if (clear) return {...p,y};
  }
  return null;
}
