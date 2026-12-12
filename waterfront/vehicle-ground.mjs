import { CAR } from '../src/sim/car.ts';
import { CURB_BASE_LIFT } from './curbs.mjs';
import { crossingBlend } from './soma-streets/crossing.mjs';
import { restingSuspension, wheelOffsets } from './suspension.mjs';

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
  const cos = Math.cos(c.heading), sin = Math.sin(c.heading), heights = [];
  for (const [right, rear] of wheelOffsets) {
    const x = c.x + cos * right - sin * rear, z = c.z + sin * right + cos * rear;
    if (surface.deckAt(x, z) !== top) return null; // edge or ramp
    if (!springs) continue;
    const ground = surface.ground(x, z);
    const support = Math.max(0, top - ground - CURB_BASE_LIFT);
    const wheel = springs.wheels?.[heights.length];
    if (ground > top || !Number.isFinite(wheel) || Math.abs(wheel - support) > .06) return null;
    heights.push(support);
  }
  if (!springs) return { y: top, pitch: 0, roll: 0 };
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
  }
  return { y: c.y + lift, pitch: c.pitch ?? 0, roll: c.roll ?? 0, springs };
}

export function placeVehicle(chassis, body, c, springs, surface, lift, rock) {
  const p = vehiclePose(c, springs, surface, lift);
  chassis.position.set(c.x, p.y, c.z);
  chassis.rotation.set(p.pitch + (rock?.pitch ?? 0), -c.heading, -p.roll + (rock?.roll ?? 0), 'YXZ');
  if (body) {
    body.position.y = p.springs?.offset ?? 0;
    body.rotation.set(p.springs?.pitch ?? 0, 0, p.springs?.roll ?? 0);
  }
  return p.springs;
}
