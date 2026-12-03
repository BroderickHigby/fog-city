// Kerbs the car climbs, drops off and scrapes over (owner, 2026-11-30: "let's use the real sf kerbs and
// use physics to make sure the car can bounce or jump or not get stuck like the underplate of the car
// can skid or something on it"). The kerbs keep their city-wide height (curbs.mjs; the 55 Jefferson St
// step is about 23 cm). Pure: no three.js, no DOM, no clock. suspension.mjs and race/car-step.mjs call it.
//
//  - The tyre is a disc of KERB.wheelRadius. Its hub stands on the highest point of the surface under the
//    disc along the way it rolls (tyreSupport): it starts to climb a step when the edge touches the front
//    of the tyre and follows the arc round the edge, and down a step it rolls off the edge the same way.
//  - Climbing takes speed along the face's normal (edgeLoss): the energy to lift that corner, which the
//    tyre's grip and the drive cap at KERB.climbResist, and the strike of a steep edge, a share of the
//    speed into it for each tyre radius of rise. A slow car slows hard, a fast one barely; along the kerb
//    nothing.
//  - The floor and the bumpers (FLOOR) touch a raised surface only (never the road plane): a stiff
//    contact under the body that carries it, and a sliding friction that slows the car. The tyres keep
//    some drive while the body rides on its floor, so the car moves on.
//  - A car held still on a kerb with the throttle open for KERB.stuck.after s gets a small push free.
import { CAR } from '../src/sim/car.ts';

const g = 9.81;
export const KERB = Object.freeze({
  wheelRadius: 0.34, // m (vehicle.js draws the taxi's wheels at 0.34)
  // Distances along the tyre's rolling direction that the disc is probed at, m (both ways).
  probes: Object.freeze([0, 0.05, 0.1, 0.15, 0.19, 0.23, 0.26, 0.29, 0.31, 0.325, 0.335]),
  liftShare: 0.25, // the share of the car's mass each corner lifts
  climbResist: 1.6, // m/s² per wheel: the most a climb takes from the car (the tyre's grip and the drive climb the rest)
  // The strike of a steep edge: the speed into it lost per tyre radius of rise is strike × √(into × strikeRef):
  // a share of the speed that falls as the speed rises (the tyre and the springs take more of a fast hit).
  strike: 0.035, strikeRef: 10,
  steep: Object.freeze([0.3, 0.3]), // a rise is a strike from this slope, fully at this much more
  // The floor: a raised surface higher than this over the road plane can touch it (never the road itself).
  floorFrom: 0.03,
  floorK: 160000, floorDamping: 7000, // N/m and N s/m of the contact under the body
  floorReach: 0.2, // m: a surface more than this into the floor is a face the body runs into (the sim's walls), not one it rides on
  floorMu: 0.3, // the body sliding on stone
  floorTraction: 0.7, // the tyres' share of drive kept while the body rides on its floor
  stuck: Object.freeze({ speed: 0.3, throttle: 0.2, after: 2, push: 2, lift: 0.8, contactTicks: 10 }),
});

const drop = (d) => KERB.wheelRadius - Math.sqrt(Math.max(0, KERB.wheelRadius ** 2 - d * d));
const DROPS = KERB.probes.map(drop);

/**
 * The height the hub of a tyre at (x, z) rolling along (fx, fz) stands at: the highest point of the
 * surface under its disc. A flat surface gives contact(x, z) itself.
 */
export function tyreSupport(contact, x, z, fx, fz) {
  const here = contact(x, z);
  const r = KERB.wheelRadius * 0.98, ax = contact(x + fx * r, z + fz * r), bx = contact(x - fx * r, z - fz * r);
  const mx = contact(x + fx * r * 0.5, z + fz * r * 0.5), bm = contact(x - fx * r * 0.5, z - fz * r * 0.5);
  // (flat under the whole disc: nothing to climb)
  if (ax === here && bx === here && mx === here && bm === here) return here;
  let best = here;
  for (let k = 1; k < KERB.probes.length; k++) {
    const d = KERB.probes[k], dr = DROPS[k];
    const ahead = contact(x + fx * d, z + fz * d) - dr, behind = contact(x - fx * d, z - fz * d) - dr;
    if (ahead > best) best = ahead;
    if (behind > best) best = behind;
  }
  return best;
}

/** The least horizontal run a tyre needs to rise `rise` over an edge, m. */
const arcRun = (rise) => Math.sqrt(Math.max(0, 2 * KERB.wheelRadius * rise - rise * rise));

/**
 * The speed (m/s) one tyre's climb takes this tick from the car's speed `into` the face (m/s, > 0):
 * `rise` the hub's support rose (m), `travel` the car moved (m), over `dt` s.
 */
export function edgeLoss(into, rise, travel, dt) {
  if (!(into > 0) || !(rise > 0)) return 0;
  const lift = Math.min(into - Math.sqrt(Math.max(0, into * into - 2 * KERB.liftShare * g * rise)), KERB.climbResist * dt);
  // (a ramp rises gently; an edge rises at least as steeply as the tyre's arc round it allows)
  const slope = rise / Math.max(1e-6, Math.min(travel, arcRun(rise)));
  const steep = Math.max(0, Math.min(1, (slope - KERB.steep[0]) / KERB.steep[1]));
  const hit = KERB.strike * Math.sqrt(into * KERB.strikeRef) * (rise / KERB.wheelRadius) * steep;
  return Math.min(into, lift + hit);
}

// The floor and bumper points: [right, rear (+z toward the rear, as wheelOffsets), height over the road at rest].
export const FLOOR = Object.freeze([
  [-0.6, -0.66, 0.16], [0, -0.66, 0.16], [0.6, -0.66, 0.16],
  [-0.6, 0, 0.16], [0, 0, 0.16], [0.6, 0, 0.16],
  [-0.6, 0.66, 0.16], [0, 0.66, 0.16], [0.6, 0.66, 0.16],
  [-0.6, -2.05, 0.28], [0.6, -2.05, 0.28], // front bumper
  [-0.6, 2.1, 0.31], [0.6, 2.1, 0.31], // rear bumper
].map(Object.freeze));

/** The world point of floor point `p` of a car. */
export function floorPoint(car, p, sin = Math.sin(car.heading), cos = Math.cos(car.heading)) {
  const [right, rear] = p;
  return [car.x + cos * right - sin * rear, car.z + sin * right + cos * rear];
}

/**
 * The raised surface under each floor point (m over the road plane), or null when none is high enough
 * to reach the floor (the road plane never touches it).
 */
export function floorGround(car, contact) {
  const sin = Math.sin(car.heading), cos = Math.cos(car.heading);
  let any = false;
  const h = FLOOR.map((p) => {
    const y = contact(...floorPoint(car, p, sin, cos));
    if (y > KERB.floorFrom) { any = true; return y; }
    return null;
  });
  return any ? h : null;
}

/**
 * The floor's push up (N) at one point, with its body height and vertical speed there: a stiff contact
 * that only pushes.
 */
export function floorForce(ground, bodyY, bodySpeed) {
  const into = ground - bodyY;
  if (!(into > 0) || into > KERB.floorReach) return 0;
  return Math.max(0, KERB.floorK * into - KERB.floorDamping * bodySpeed);
}

/** The slide on the floor: the car's velocity after `impulse` (N s) of load carried by the floor. */
export function floorSlide(car, impulse) {
  const v = Math.hypot(car.speed, car.lateral);
  if (!(impulse > 0) || v < 1e-9) return car;
  const k = Math.max(0, v - (KERB.floorMu * impulse) / CAR.mass) / v;
  return { ...car, speed: car.speed * k, lateral: car.lateral * k };
}

/** True while the car stands on a kerb: its wheels at different heights, or its floor on a step. */
export const onKerb = (s) => Boolean(s.kerb?.floor > 0) || Math.max(...s.supports) - Math.min(...s.supports) > 0.04;

/**
 * Never stuck: a car held under KERB.stuck.speed on a kerb with the throttle open (or reverse held)
 * for KERB.stuck.after s is pushed free, a little up and the way it is driven. Returns { car, suspension }.
 */
export function unstick(car, s, input, dt) {
  if (s.tumble || car.grounded === false) return { car, suspension: s.kerbStill ? { ...s, kerbStill: 0 } : s };
  const S = KERB.stuck;
  const forward = (input?.throttle ?? 0) > S.throttle, back = !forward && (input?.brake ?? 0) > S.throttle && car.speed <= 0.05;
  // (a car held by a wall, a post or another car is not stuck on a kerb: the sim's contact holds it)
  const held = (forward || back) && Math.hypot(car.speed, car.lateral) < S.speed && onKerb(s) && (car.sinceContact ?? Infinity) > S.contactTicks;
  const still = held ? (s.kerbStill ?? 0) + dt : 0;
  if (still < S.after - 1e-9) return { car, suspension: still === (s.kerbStill ?? 0) ? s : { ...s, kerbStill: still } };
  const dir = forward ? 1 : -1;
  return {
    car: { ...car, speed: car.speed + dir * S.push },
    suspension: { ...s, kerbStill: 0, kerbNudges: (s.kerbNudges ?? 0) + 1, velocity: (s.velocity ?? 0) + S.lift, atRest: false },
  };
}
