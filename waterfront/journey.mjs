import { priceFare, quoteRide } from './taximeter.mjs';
import { makeCar, stepCar } from '../src/sim/car.ts';
import { roadGround } from './crossings/streets.mjs';
import { DT, SIM_VERSION } from '../src/sim/contract.ts';
import { circleBlockedBand, meshGroundHeight, groundWater } from '../src/sim/world.ts';
import { CLEARWAY_BEFORE_M, KERB_SIDE_M, LANE_SIDE_M } from './fare-kerb.mjs';

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const angle = (v) => Math.atan2(Math.sin(v), Math.cos(v));
export function spawnCab(world, route, s = 24) {
  const p = route.at(s, route.lane(s));
  return makeCar(p.x, p.z, p.heading, roadGround(world, p.x, p.z));
}
// Sample block interiors. The guide, traffic, and taxi all use the same directed lane.
export function randomStart(world, route, occupied = () => false, random = Math.random) {
  const candidates = route.streets.flatMap((street, i) => {
    const end = Math.min(route.streets[i+1]?.s ?? route.length, route.length - 220);
    const length = end - street.s;
    return length > 55 ? [street.s + 20 + random() * (length - 40)] : [];
  });
  for (let n = candidates.length; n > 0; n--) {
    const pick = Math.floor(random() * n);
    const s = candidates[pick];
    candidates[pick] = candidates[n - 1];
    const centre = route.at(s, route.lane(s));
    if (occupied(centre.x, centre.z)) continue;
    const clear = [-2, 0, 2, 8, 16].every(d => {
      const p = route.at(s+d, route.lane(s+d)), y = meshGroundHeight(world,p.x,p.z);
      return Math.cos(p.heading-centre.heading) > .98 && !groundWater(world,p.x,p.z)
        && !circleBlockedBand(world,p.x,p.z,1.15,y+.22,y+1.75);
    });
    if (clear) return s;
  }
  return 24;
}
export function advanceCab(
  world,
  car,
  input,
  obstacles = [],
  contacts = [],
  traction = 1,
  dimensions,
  tireContact,
  rideSurface,
) {
  return stepCar(world, car, input, obstacles, traction, contacts, dimensions, SIM_VERSION, tireContact, rideSurface);
}

export function clearFareStop(world, curbs, parked, place) {
  if (!parked.open(place.x, place.z)) return false;
  const sin = Math.sin(place.heading),
    cos = Math.cos(place.heading);
  // Loading happens on the right sidewalk and outside intersection mouths.
  // (a stop beside the parked row is `curb` further from that sidewalk: openCurb)
  const kerb = place.curb ?? place;
  const px = kerb.x + cos * 3.1,
    pz = kerb.z + sin * 3.1;
  if (curbs.contact(px, pz) < 0.1) return false;
  const py = meshGroundHeight(world, px, pz);
  if (circleBlockedBand(world, px, pz, 0.33, py + 0.2, py + 1.9)) return false;
  for (const along of [-1.32, 1.32]) {
    const x = place.x + sin * along,
      z = place.z - cos * along,
      y = meshGroundHeight(world, x, z);
    if (circleBlockedBand(world, x, z, 0.94, y + 0.2, y + 1.65)) return false;
  }
  return true;
}
// A stopped cab needs a straight approach and enough room to pull out again.
// This also rejects a hail from the other face of a hairpin or intersection.
export function guidedCurb(route, target) {
  const pos = route.nearest(target.x, target.z);
  if (pos.d < .45 || pos.dist > route.street(pos.s).width / 2 + .6) return false;
  // (the run-in is the cab's whole slant from its lane, CLEARWAY_BEFORE_M: a stop just past a turn made every
  // driver cut the corner into the parked row, Taylor St north of Broadway, playthrough bots 2026-12-14)
  return [-CLEARWAY_BEFORE_M, -10, 0, 12].every(offset => Math.cos(route.at(pos.s + offset).heading - target.heading) > .88);
}

// A stop is in the parking strip, KERB_SIDE_M from the kerb. With `laneSide` (a caller whose canStop
// knows the kerb's parked cars, fare-kerb.mjs kerbFree) a free kerb is looked for within KERB_SEARCH_M of
// the place wanted; failing that the stop is beside the parked row, LANE_SIDE_M out, or at a free kerb
// further off, whichever is nearer. `curb` on a stop beside the row is the kerb place next to it, for
// the checks that are about the kerb and the sidewalk.
const KERB_SEARCH_M = 20;
function openCurb(route, preferred, min, max, canStop, side = 1, laneSide = false) {
  const passes = laneSide ? [[KERB_SEARCH_M, [KERB_SIDE_M]], [100, [KERB_SIDE_M, LANE_SIDE_M]]] : [[100, [KERB_SIDE_M]]];
  for (const [reach, insets] of passes) {
    for (let radius = 0; radius <= reach; radius += 5) {
      for (const offset of radius ? [radius, -radius] : [0]) {
        const at = preferred + offset;
        if (at < min || at > max) continue;
        if (side < 0 && route.street(at).oneway) continue;
        const half = route.street(at).width / 2, kerb = Math.max(1, half - KERB_SIDE_M);
        for (const inset of insets) {
          const out = Math.max(1, half - inset);
          if (inset !== KERB_SIDE_M && out > kerb - 1) continue; // (a street too narrow to stand beside its parked row)
          const place = route.at(at, side * out);
          if (side < 0) place.heading += Math.PI;
          if (inset !== KERB_SIDE_M) {
            const curb = route.at(at, side * kerb);
            place.curb = { x: curb.x, z: curb.z, heading: place.heading, s: curb.s };
          }
          if (canStop(place)) return { ...place, side };
        }
      }
    }
  }
  return null;
}

export function startFare(route, s, canStop = () => true, hail = null, manual = false, sequence = 0, destinationMetres, laneSide = false) {
  const end = route.length;
  const nearEnd = end - s < 200;
  if (nearEnd && !manual) return null;
  const pickup = hail?.stop ?? (nearEnd
    ? openCurb(route, Math.max(4, s - 28), 4, end - 1, canStop, 1, laneSide)
    : openCurb(route, Math.min(end - 150, s + 126), s + 40, end - 130, canStop, 1, laneSide));
  if (!pickup) return null;
  const returning = manual && (pickup.side < 0 || end - pickup.s < 145);
  const distance = sequence ? 240 + ((Math.imul(sequence, 193) + (hail?.id ?? 0)*13) >>> 0) % 540 : 390;
  let drop = returning ? null : openCurb(route, Math.min(end - 20, destinationMetres ?? (pickup.s + distance)), pickup.s + 85, end - 12, canStop, 1, laneSide);
  if (!drop && manual) {
    const preferred = Math.max(10, pickup.s - distance);
    drop = openCurb(route, preferred, 4, pickup.s - 75, canStop, -1, laneSide)
      ?? openCurb(route, preferred, 4, pickup.s - 75, canStop, 1, laneSide);
  }
  if (!drop) return null;
  const terms = quoteRide(route, pickup, drop);
  return { phase: 'pickup', pickup, drop, left: 90, ...terms, hold: 0, metres: 0, seconds: 0, manual, riderId: hail?.id };
}
export function fareTarget(fare) {
  return fare?.phase === 'pickup' ? fare.pickup : fare?.phase === 'drop' ? fare.drop : null;
}
export function updateFare(fare, car, dt, waitingAtControl = false, pickupReady = true, passengerAboard = false) {
  const target = fareTarget(fare);
  if (!target) return fare;
  const clockRunning = !waitingAtControl && (fare.phase === 'drop' || !fare.tripId);
  const left = Math.max(0, fare.left - (clockRunning ? dt : 0));
  // A late rider can still get home. Unmetered challenge fares retain their expiry.
  if (left === 0 && !fare.tripId) return { ...fare, left, hold: 0, phase: 'expired' };
  const dx = target.x - car.x, dz = target.z - car.z;
  const along = dx * Math.sin(target.heading) - dz * Math.cos(target.heading);
  const across = dx * Math.cos(target.heading) + dz * Math.sin(target.heading);
  const inside = fare.manual
    ? Math.abs(along) < 8 && Math.abs(across) < 3.8
    : Math.hypot(dx, dz) < 3.25;
  const hold = inside && Math.abs(car.speed) < 0.7 ? fare.hold + dt : 0;
  const leg = fare.phase==='drop';
  const overdue = (fare.overdue ?? 0) + (leg && clockRunning ? Math.max(0, dt - fare.left) : 0);
  const metres = (fare.metres??0) + (leg ? Math.hypot(car.speed,car.lateral??0)*dt : 0);
  const seconds = (fare.seconds??0) + (leg ? dt : 0);
  if (leg && fare.tripId && priceFare({...fare,overdue}) === 0)
    return {...fare,hold:0,left,metres,seconds,overdue,phase:'complete',depleted:true};
  if ((fare.phase === 'pickup' && passengerAboard) || (hold >= 1 && (fare.phase !== 'pickup' || pickupReady)))
    return {
      ...fare, metres, seconds, overdue,
      hold: 0,
      left: fare.phase === 'pickup' ? (fare.tripId ? fare.allowance : 105) : left,
      phase: fare.phase === 'pickup' ? 'drop' : 'complete',
    };
  return { ...fare, hold, left, metres, seconds, overdue };
}

/**
 * Is the guided car's lane at route metre `s` beside the row of cars parked at the curb, with less than 1 m to spare?
 * (fare-kerb.mjs LANE_SIDE_M: the middle of a cab that is beside the row is 3.8 m from the curb. At its free cruise
 * the guided cab runs up to 0.7 m wide in a bend under 0.2 rad.) True on a residential or collector street (11 m,
 * 0 m to spare) and in the curb lane of an arterial; false in the middle lane of a 14.7 m arterial (3.5 m to spare).
 * A route that does not give its street's width counts as beside the row.
 */
export function besideParkedRow(route, s, laneOffset) {
  const width = route.street?.(s)?.width;
  if (!(width > 0)) return true;
  return width / 2 - LANE_SIDE_M - Math.abs(laneOffset ?? route.lane(s)) < 1;
}

// A passenger ride exercises exactly the same controls and contacts as keyboard
// driving. The lookahead shrinks on tight corners, with braking before the bend.
/** The braking Ride along's driver plans with, m/s^2: a bend or a light (2.1 before: it slowed from half a block away), and
 * the curb, gently, beside people on the sidewalk. */
const TOUR_BRAKE = 3.2, CURB_BRAKE = 2.1;
export function tourInput(route, car, projection, stop, cruiseSpeed = 17, laneOffset) {
  const s = projection.s,
    velocity = Math.max(0, car.speed);
  const look = clamp(4 + velocity * 0.62, 4, 16);
  let speedLimit = cruiseSpeed;
  for (const distance of [4, 10, 18, 30, 45, 60]) {
    const turn = Math.abs(
      angle(route.at(s + distance + 3).heading - route.at(s + Math.max(0, distance - 8)).heading),
    );
    // (a slight bend slows the cab too, on the same curve, where its lane is beside the parked row: before, a bend
    // under 0.2 rad set no limit, the guided cab took it at its free cruise of 23.8 m/s, ran wide and struck the first
    // parked car past it. 0.2 rad gives 12.4 m/s as before, 0.1 rad 14.9 m/s, 0.04 rad 17.5 m/s. A lane with room
    // beside it, as the middle lane of the Embarcadero, keeps its speed through a slight bend.)
    if (turn > 0.2 || (turn > 0.04 && besideParkedRow(route, s + distance, laneOffset))) {
      const cornerSpeed = clamp(7 / Math.sqrt(turn + 0.12), 3.5, 17.5);
      speedLimit = Math.min(speedLimit, Math.sqrt(cornerSpeed ** 2 + 2 * TOUR_BRAKE * Math.max(0, distance - 11)));
    }
  }
  const destination = stop ?? route.at(route.length - 4, 1.6);
  const remaining = destination.s - s;
  const lane = laneOffset ?? route.lane(s);
  const curb = route.nearest(destination.x, destination.z).d;
  const near = clamp(1 - remaining / 34, 0, 1);
  const offset = lane + (curb - lane) * near;
  // Look ahead along the lane, not along the street's middle: round a sharp corner on the lane's inside
  // (a right turn in the right-hand lane) the lane is shorter by 2·offset·tan(turn/2) (a right angle's at
  // most), and a point that far along the middle is still short of the corner, straight ahead. Steered for it, the car began its turn
  // late and swung a lane wide. (Beach St into Scott St at the jog, 2026-12-04: a car turning right came
  // round into the oncoming lane and stood there nose to nose with the guided cab.)
  const bend = angle(route.at(s + look + 4).heading - route.at(s).heading);
  const reach = look + (bend * offset > 0 ? 2 * Math.abs(offset) * Math.tan(Math.min(Math.abs(bend), 1.57) / 2) : 0);
  const target = remaining < reach ? destination : route.at(s + reach, offset);
  const dx = target.x - car.x,
    dz = target.z - car.z;
  const bearing = Math.atan2(dx, -dz);
  const error = angle(bearing - car.heading);
  const steer = clamp(error * (2.1 + velocity * 0.18) - car.yawRate * 0.36, -1, 1);
  const distance = Math.hypot(destination.x - car.x, destination.z - car.z);
  if (remaining < 75) speedLimit = Math.min(speedLimit, Math.sqrt(2 * (stop?.kind ? TOUR_BRAKE : CURB_BRAKE) * Math.max(0, distance - 1)));
  // A guided cab can drift past its pull-over point on a bend. Back into reach of
  // the fare at walking speed, while traffic and signal holds take precedence.
  if (stop && !stop.kind && cruiseSpeed > 0 && remaining < -.8 && distance > 2.9 &&
      dx * Math.sin(car.heading) - dz * Math.cos(car.heading) < -1) {
    const reverseError = angle(bearing - car.heading - Math.PI);
    return { throttle: car.speed > -1.55 ? -.45 : 0, brake: car.speed > .7 ? 1 : 0,
      steer: clamp(-reverseError * 1.6, -1, 1), actions: 0 };
  }
  if (distance < 1.8 || remaining < -0.8) speedLimit = 0;
  if (Math.abs(error) > 0.85) speedLimit = Math.min(speedLimit, 4);
  return {
    throttle: clamp((speedLimit - velocity) * 0.55, 0, 1),
    brake: speedLimit === 0 ? 1 : clamp((velocity - speedLimit) * 0.32, 0, 1),
    steer,
    actions: 0,
  };
}
export { DT };
