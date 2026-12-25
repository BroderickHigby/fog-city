import { CAR } from '../src/sim/car.ts';
import { crossingBlend } from './soma-streets/crossing.mjs';
import { sunkIn } from './above-road.mjs';
import { turn } from './knockables/body.mjs';
import { ROLL } from './rollover.mjs';
import { rockLift } from './street-vehicles.mjs';
import { deckSupports, restingSuspension } from './suspension.mjs';

// The median road ribbon at the parked fleet is 15 cm above terrain. The
// surveyed Third Street crossing cuts that ribbon down to the junction plane.
export const FLEET_DRAW_LIFT_M = .155;
export function fleetDrawLift(x, z) {
  return FLEET_DRAW_LIFT_M - .13 * crossingBlend(x, z);
}

// A deck is flat even when the terrain below it slopes into the bay. The
// springs already include that difference. Subtract only their static support,
// keeping the live wheel travel, braking pitch and cornering roll.
function deckPose(c, springs, surface, top) {
  // Traffic has no springs to confirm contact. A deck with enough clearance
  // for the car to pass underneath cannot be its floor.
  if (top < c.y - .02 || (!springs && top >= c.y + CAR.bodyHeight)) return null;
  const heights = deckSupports(c, top, surface.deckAt, springs && surface.ground, surface.apron);
  if (!heights) return null;
  if (!springs) return { y: top, pitch: 0, roll: 0 };
  if (!heights.every((h, i) => Number.isFinite(springs.wheels?.[i]) && Math.abs(springs.wheels[i] - h) <= .06)) return null;
  const rest = restingSuspension(heights);
  return { y: top, pitch: 0, roll: 0, springs: {
    ...springs, offset: springs.offset - rest.offset,
    pitch: springs.pitch - rest.pitch, roll: springs.roll - rest.roll,
    wheels: springs.wheels.map((h, i) => h - heights[i]),
  } };
}

// At placement makeCar has no grade yet. Parked cars can stay in this first
// pose indefinitely. Use the same terrain plane as the first driving tick.
export function gradeAtRest(c, surface) {
  if (!surface || c.grounded === false || c.pitch || c.roll || c.speed || c.lateral) return c;
  const plane = surface.plane(c);
  if (Math.abs(plane.h - c.y) >= .12) return c; // e.g. a car already placed on a raised pier
  return { ...c, y: plane.h, pitch: Math.atan(plane.slopeF), roll: -Math.atan(plane.slopeR) };
}

export function vehiclePose(c, springs, surface, lift = fleetDrawLift(c.x, c.z)) {
  if (surface && c.grounded !== false && !springs?.tumble) {
    const deck = surface.deckAt(c.x, c.z);
    if (deck != null) {
      const flat = deckPose(c, springs, surface, deck);
      if (flat) return flat;
    }
    c = gradeAtRest(c, surface);
    lift = surface.drawLift?.(c.x, c.z) ?? lift;
  }
  return { y: c.y + lift, pitch: c.pitch ?? 0, roll: c.roll ?? 0, springs };
}

function raise(chassis, body, c, p, surface) {
  if (!surface?.ground || !p.springs || surface.deckAt(c.x, c.z) != null) return;
  chassis.updateMatrix(); body.updateMatrix();
  chassis.position.y += sunkIn(chassis, body, p.springs, surface.ground, p.y - c.y);
}

export function placeVehicle(chassis, body, c, springs, surface, lift, rock) {
  const p = vehiclePose(c, springs, surface, lift);
  chassis.position.set(c.x, p.y + rockLift(rock), c.z);
  chassis.rotation.set(p.pitch + (rock?.pitch ?? 0), -c.heading, -p.roll + (rock?.roll ?? 0), 'YXZ');
  if (body && p.springs?.turn) {
    // A car going over (rollover.mjs): the whole body, about its center of mass, in the world's own frame.
    const { q, high } = p.springs.turn, half = c.heading / 2, a = Math.sin(half), b = Math.cos(half);
    chassis.rotation.set(0, -c.heading, 0, 'YXZ');
    // (the chassis's own turn, -heading about y, taken off first)
    const local = [b * q[0] + a * q[2], b * q[1] + a * q[3], b * q[2] - a * q[0], b * q[3] - a * q[1]];
    const [x, y, z] = turn(local, 0, ROLL.com, 0);
    body.quaternion.set(...local);
    body.position.set(-x, high - y, -z);
    raise(chassis, body, c, p, surface);
    return p.springs;
  }
  if (body) {
    body.position.x = body.position.z = 0;
    body.position.y = p.springs?.offset ?? 0;
    body.rotation.set(p.springs?.pitch ?? 0, 0, p.springs?.roll ?? 0);
    raise(chassis, body, c, p, surface);
  }
  return p.springs;
}
