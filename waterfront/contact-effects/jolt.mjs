// The sprung body's reaction to a collision. PROPOSED: it changes the driving
// feel, so main.js should call it only with the owner's approval (API.md in the
// QA folder gives the one-line hook).
//
// suspension.mjs pitches and rolls the body from the cab's acceleration, as if
// every force acted at the tyres, and clamps it to 1.6 g so the terrain lattice
// cannot shake the body. A wall or another body stops the cab in one tick, so a
// 12 m/s frontal hit pitches the body less than 0.4 degrees: a hard brake stop
// from the same speed pitches it 2.5 degrees. In a real sedan the bumper beam
// meets the obstacle below the sprung centre of mass, and the impulse turns the
// body about it: the nose dives and the rear unloads; a side hit rolls the body
// toward the obstacle.
//
// collisionJolt adds that angular impulse to the body's pitch and roll rates,
// less the share the clamped acceleration already gave. Pure: it returns a new
// suspension state and never mutates its input.
import { CAR } from '../../src/sim/car.ts';
import { DT } from '../../src/sim/contract.ts';
import { TIRE_DV } from './impacts.mjs';

// The chassis constants of suspension.mjs (not exported there).
const SPRUNG_MASS = CAR.mass - 4 * 38,
  PITCH_INERTIA = 2240,
  ROLL_INERTIA = 720,
  PITCH_ARM = 0.5,
  ROLL_ARM = 0.45,
  LIMIT = 1.6 * 9.81;
// Height of the sprung centre of mass above the bumper beam and sill line, m.
export const IMPACT_ARM = { pitch: 0.1, roll: 0.12 };

const worldVelocity = (c) => {
  const s = Math.sin(c.heading),
    k = Math.cos(c.heading);
  return [s * c.speed + k * c.lateral, -k * c.speed + s * c.lateral];
};

/** The velocity change (world m/s) that contacts gave the cab this tick. */
export function collisionDv(before, car, contacts) {
  if (contacts?.length) {
    let x = 0,
      z = 0;
    for (const c of contacts) {
      const felt = (c.felt ?? 1) / CAR.mass; // (a car the player goes on through: he feels a share of the blow)
      x += (c.j * c.nx + c.jt * c.tx) * felt;
      z += (c.j * c.nz + c.jt * c.tz) * felt;
    }
    return [x, z];
  }
  if (car.sinceContact !== 0 || car.personBumps > before.personBumps) return [0, 0];
  const [ax, az] = worldVelocity(before),
    [bx, bz] = worldVelocity(car);
  const dx = bx - ax,
    dz = bz - az,
    dv = Math.hypot(dx, dz);
  // The tyres alone can change the velocity this much in a tick.
  const extra = Math.max(0, dv - TIRE_DV);
  return dv > 0 ? [(dx / dv) * extra, (dz / dv) * extra] : [0, 0];
}

// The part of a body-axis velocity change the clamped acceleration already turned.
function remaining(dv, arm, dt) {
  const physical = SPRUNG_MASS * dv * arm.impact;
  const applied = SPRUNG_MASS * Math.max(-LIMIT, Math.min(LIMIT, dv / dt)) * dt * arm.chassis;
  return Math.abs(physical) > Math.abs(applied) ? physical - applied : 0;
}

/**
 * @param suspension the state after stepCurb this tick
 * @param before the cab at the start of the tick
 * @param advanced the cab advanceCab returned (before rolling drag and kerbs)
 * @param contacts advanceCab's contact list
 */
export function collisionJolt(suspension, before, advanced, contacts, dt = DT) {
  const [dx, dz] = collisionDv(before, advanced, contacts);
  if (Math.hypot(dx, dz) < 0.05 || !advanced.grounded) return suspension;
  const s = Math.sin(advanced.heading),
    k = Math.cos(advanced.heading);
  const forward = dx * s - dz * k,
    right = dx * k + dz * s;
  const pitch = remaining(forward, { impact: IMPACT_ARM.pitch, chassis: PITCH_ARM }, dt) / PITCH_INERTIA;
  const roll = remaining(right, { impact: IMPACT_ARM.roll, chassis: ROLL_ARM }, dt) / ROLL_INERTIA;
  if (!pitch && !roll) return suspension;
  return {
    ...suspension,
    atRest: false,
    pitchRate: suspension.pitchRate + pitch,
    rollRate: suspension.rollRate + roll,
  };
}
