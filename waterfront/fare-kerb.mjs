// A booked fare's kerb is a clear loading zone.
//
// A fare stops with the cab's middle 1.75 m in from the kerb (journey.mjs startFare, promenade
// localHail): the parking strip, where the generic city's kerb cars stand (street-life/plan.mjs
// planKerb: a row of them, 0.3 m from the kerb, on most residential blocks). The dispatch checks a
// stop, its pull-in and its pull-out against the route's own parked cars (city-dispatch.mjs
// `loading`), but the kerb cars are planned tile by tile as the city streams in and it never saw
// them: Ride Along's driver steered into the row to reach the rider, was shoved clear, and hit the
// next car pulling out. The fare paid for each blow and for the time lost.
//
// So the kerb cars leave a booked stop alone, as real cars leave a white zone: no kerb car stands
// where the cab pulls in, waits, or pulls out. Pure and deterministic: no three.js, no DOM, no clock.
import { CAR } from '../src/sim/car.ts';

/** Room kept on each side of the cab's body along its way in and out (m). */
export const CLEARWAY_MARGIN_M = 0.45;
/** How far before the stop the guided cab has left its lane for the kerb, and how far past it is back (m). */
export const CLEARWAY_BEFORE_M = 24, CLEARWAY_AFTER_M = 14;
/** The cab's standing room at the stop, each way along the kerb (m; the dispatch's own: city-dispatch.mjs). */
export const CLEARWAY_STAND_M = 7;
/** A stop's clearway is given up once the cab is this far from it (m), out of sight of the kerb. */
export const CLEARWAY_RELEASE_M = 90;

/**
 * The ground a cab covers at a fare stop, as circles [{ x, z, r }] a metre apart: the standing room
 * at the kerb and, for a stop on the route's own (right) side, the slant in from its lane and back
 * out to it, the same slant the dispatch checks for parked cars. `stop` is a fare's pickup or drop
 * ({ x, z, heading, side }); `route` the route it was booked on.
 */
export function fareClearway(route, stop, margin = CLEARWAY_MARGIN_M) {
  const r = CAR.halfWidth + margin, out = [];
  const sin = Math.sin(stop.heading), cos = Math.cos(stop.heading);
  for (let d = -CLEARWAY_STAND_M; d <= CLEARWAY_STAND_M; d++) out.push({ x: stop.x + sin * d, z: stop.z - cos * d, r });
  if (stop.side < 0) return out; // (the far kerb: the player's own stop, never the guided cab's)
  const curb = route.nearest(stop.x, stop.z);
  for (let along = -CLEARWAY_BEFORE_M; along <= CLEARWAY_AFTER_M; along++) {
    const at = curb.s + along;
    if (at < 0 || at > route.length) continue;
    const lane = route.lane(at), blend = along < 0 ? 1 + along / CLEARWAY_BEFORE_M : 1 - along / CLEARWAY_AFTER_M;
    const p = route.at(at, lane + (curb.d - lane) * blend);
    out.push({ x: p.x, z: p.z, r });
  }
  return out;
}

/** The box around a clearway's circles ([x0, z0, x1, z1]), for a quick first test; null for none. */
export function clearwayBox(zone) {
  if (!zone?.length) return null;
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (const k of zone) { x0 = Math.min(x0, k.x - k.r); z0 = Math.min(z0, k.z - k.r); x1 = Math.max(x1, k.x + k.r); z1 = Math.max(z1, k.z + k.r); }
  return [x0, z0, x1, z1];
}

/**
 * Does a kerb car (street-life/plan.mjs: { x, z, angle, half, r }, nose along (sin angle, cos angle))
 * reach into a clearway? Its body is taken as the three circles the cab meets it by.
 */
export function inClearway(c, zone, box = null) {
  if (!zone?.length) return false;
  if (box && (c.x + c.half < box[0] || c.x - c.half > box[2] || c.z + c.half < box[1] || c.z - c.half > box[3])) return false;
  const fx = Math.sin(c.angle), fz = Math.cos(c.angle), along = Math.max(0, c.half - c.r);
  for (const a of [-along, 0, along]) {
    const x = c.x + fx * a, z = c.z + fz * a;
    for (const k of zone) {
      const reach = k.r + c.r;
      if (Math.abs(k.x - x) < reach && Math.abs(k.z - z) < reach && Math.hypot(k.x - x, k.z - z) < reach) return true;
    }
  }
  return false;
}

/**
 * The clearways a game holds: a booked fare's two stops, each kept until the cab has driven away
 * from it (a car put back beside a cab still at the kerb would stand in it).
 *   book(route, fare)   the fare's pickup and drop join the list
 *   release(car, fare)  drops every stop that is not `fare`'s and is CLEARWAY_RELEASE_M from the car; true when the list changed
 *   zone()              every circle held, for street-life's clearway()
 */
export function createFareClearways() {
  let held = [];
  const same = (a, b) => a && b && a.x === b.x && a.z === b.z;
  return {
    book(route, fare) {
      for (const stop of [fare?.pickup, fare?.drop]) {
        if (!stop || held.some((h) => same(h.stop, stop))) continue;
        held.push({ stop, zone: fareClearway(route, stop) });
      }
      return held.length;
    },
    release(car, fare = null) {
      const before = held.length;
      held = held.filter(({ stop }) => same(stop, fare?.pickup) || same(stop, fare?.drop)
        || Math.hypot(stop.x - car.x, stop.z - car.z) < CLEARWAY_RELEASE_M);
      return held.length !== before;
    },
    zone: () => held.flatMap((h) => h.zone),
    info: () => ({ stops: held.length }),
  };
}
