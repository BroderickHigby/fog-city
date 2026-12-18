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
// So a booked stop is a place no kerb car reaches: no kerb car stands where the cab pulls in, waits, or
// pulls out. And no parked car is ever taken away (or put back) where a player can see it (owner,
// 2026-12-04: the first version cleared the stop's cars at the booking, 20 m ahead of the cab, in view):
//
//  - The booking looks at the kerb cars that are planned (kerbFree): a stop goes in a gap of the row
//    (a driveway, a hydrant, a corner, an empty space), and where the row has no gap long enough within
//    reach it is beside the row, LANE_SIDE_M out from the kerb, the cab double-parked as taxis do.
//    Nothing that stands is touched.
//  - Streets that have not streamed in have no cars yet. A stop there is held as a clearway
//    (createFareClearways, street-life's clearway()), and the cars that would reach into it are left
//    out when their tile is planned, and only those beyond CLEARWAY_VIEW_M of the camera, past the
//    distance cars are drawn at: they are never seen. A stop on such a street is booked only where it
//    is that far from the cab (kerbFree's `settled`).
//    A clearway is given up only when the cab is beyond that distance (CLEARWAY_RELEASE_M), and giving
//    it up moves no car either: the tile keeps its plan.
// Pure and deterministic: no three.js, no DOM, no clock.
import { CAR } from '../src/sim/car.ts';

/** Room kept on each side of the cab's body along its way in and out (m). */
export const CLEARWAY_MARGIN_M = 0.45;
/** How far before the stop the guided cab has left its lane for the kerb, and how far past it is back (m). */
export const CLEARWAY_BEFORE_M = 24, CLEARWAY_AFTER_M = 14;
/** The cab's standing room at the stop, each way along the kerb (m; the dispatch's own: city-dispatch.mjs). */
export const CLEARWAY_STAND_M = 7;
/**
 * A stop's clearway is given up once the cab is this far from it (m): past where parked cars are drawn
 * (street-life RANGES.carFar, 380 m). Giving it up moves no car; it only lets a tile planned (or planned
 * again) after that have its whole row.
 */
export const CLEARWAY_RELEASE_M = 385;
/** The kerb's distance from a stop in the parking strip, and from one beside the parked row (m; cab's middle). */
export const KERB_SIDE_M = 1.75, LANE_SIDE_M = 3.8;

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
 * Is a stop clear of the kerb's parked cars: none reaches into its clearway? `carsIn(box)` gives the cars
 * that stand (are planned) in or near a box [x0, z0, x1, z1]: street-life's standingCars, or a plan's own.
 * `settled(box)` (optional) is false where the kerb is not planned yet and will be planned too near the
 * cab for a clearway to leave its cars out unseen (street-life plans no car out within CLEARWAY_VIEW_M of
 * the camera): such a stop is not booked.
 */
export function kerbFree(route, stop, carsIn, settled = null) {
  const zone = fareClearway(route, stop), box = clearwayBox(zone);
  if (settled && !settled(box)) return false;
  return !carsIn(box).some((c) => inClearway(c, zone, box));
}

/**
 * The nearest a kerb car may be to the camera and still be left out of a tile's plan for a clearway (m):
 * past where parked cars are drawn (street-life RANGES.carFar, 380 m), with the cab's distance from
 * the camera to spare. A car nearer than this is planned where it stands, clearway or not.
 */
export const CLEARWAY_VIEW_M = 400;
/** A stop the kerb of which is not planned yet is booked only this far from the cab (m), so that it is planned unseen. */
export const UNPLANNED_STOP_M = CLEARWAY_VIEW_M + 60;

/** The distance from (x, z) to a box [x0, z0, x1, z1] (m; 0 inside it). */
export function boxDistance(box, x, z) {
  return Math.hypot(Math.max(box[0] - x, 0, x - box[2]), Math.max(box[1] - z, 0, z - box[3]));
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
