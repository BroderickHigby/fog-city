// The per-car step (race plan 2.3 and 2.4, extracted from waterfront/main.js at the start of M2),
// so the player's car and, from M4, Dax step through the same pipeline: the tyre limits from the
// suspension's wheel loads, the sim's car step (src/sim/car.ts through journey.mjs advanceCab),
// the soft-ground drag and the suspension. Pure: no three.js, no DOM.
import { advanceCab } from '../journey.mjs';
import { rollingResistance, tireContactLimits } from '../landscape/driving-surface.mjs';
import { stepCurb, hitTumble, startTumble } from '../suspension.mjs';
import { collisionDv } from '../contact-effects/jolt.mjs';
import { unstick } from '../kerb-physics.mjs';
import { BRISK_TOUR, QUICK_NOS, QUICK_ROAD } from './tune.mjs';

import { CAR } from '../../src/sim/car.ts';
import { ROOF_STEP_M, surfaceHeight } from '../../src/sim/world.ts';

const IDLE = Object.freeze({ throttle: 0, steer: 0, brake: 0, actions: 0 });
/** A contact's body is heavy (a car, a post) when it changes the car's velocity by this share of the closing speed. */
const HEAVY = .3;

/**
 * The tyre contact the sim drives with this tick.
 *  manual     the player drives the car by hand (driver mode, not in a door sequence)
 *  tour       Ride along's driver has the wheel
 *  handbrake  the hand brake is held (Space, gamepad B or RB, the touch Drift button)
 *  nos        a NOS burst outside a race: 1, or 2 in its first hard push (street-nos.mjs)
 *  kickdown   the older kickdown tune of the sports cars (no more top speed on the quick car)
 *  ride       the sports car or street family car being driven (main.js riding.view), or null
 *             (`ride.drive.quick`: its own handling in place of QUICK_ROAD, waterfront/any-car)
 *  tune       a race tune (waterfront/race/tune.mjs) or null for today's handling
 *  legsTop    m/s a trainer rider's watts ask for past the car's own top (trainer/ride.mjs effortSpeed), or 0: the top and
 *             the pull's reach rise to it (owner, 2026-12-29: "600, 700 watts, they're going like 150 or 180 or 200")
 */
export function carLimits(car, suspension, wheels, wetness, { manual = false, tour = false, handbrake = false, kickdown = false, nos = 0, ride = null, tune = null, legsTop = 0 } = {}) {
  // A race car grips and brakes as the dry race tune in every weather (drive notes 2026-11-29,
  // item 4): the wet film keeps its spray, its sound and its tyre marks (tire-feedback.mjs reads the
  // weather's own wetness), not 12% of the tyres. Grass, sand and the wheel loads still count.
  // In free driving, transferring load costs grip. Keep the linear response
  // used to calibrate race times and Ride Along's automated steering.
  const loadSensitivity = manual && !tune ? .12 : 0;
  const limits = tireContactLimits(car, suspension, wheels, tune ? 0 : wetness, loadSensitivity);
  limits.serviceBrake = !(manual && handbrake);
  limits.quickReverse = manual;
  limits.arcadeCab = limits.quickReverse;
  if (manual && !tune) { limits.roadTyres = true; limits.quick = nos ? QUICK_NOS[nos - 1] : ride?.drive?.quick ?? QUICK_ROAD; }
  if (manual && !tune && limits.quick && legsTop > limits.quick.top) limits.quick = { ...limits.quick, top: legsTop, kickdownTop: legsTop, full: Math.max(limits.quick.full ?? 0, QUICK_NOS[0].full) };
  else if (tour && !tune) limits.quick = BRISK_TOUR;
  if (kickdown) limits.kickdown = true;
  if (suspension.tumble && tune) tune = { ...tune, drift: null, thrust: 0, kick: 0 }; // (a car on its roof drifts and boosts nothing)
  if (tune) {
    // A race car: the tune's own limits, power and steering. No kickdown: boost comes from the
    // meter (tune.thrust). M3: the drift button holds a drift (tune.drift), so it is never the
    // hand brake: the brake pedal is always the service brake.
    limits.race = tune;
    limits.kickdown = false;
    limits.serviceBrake = true;
    return limits;
  }
  if (ride) {
    // A sports car runs the taxi's handling with the kickdown tune always on and its tyres'
    // capacity scaled by extras.drive.grip (the sim still caps the sum at REFERENCE_DRIVE.grip).
    // A street family car: its grip and pull come from its mass (waterfront/any-car familyDrive).
    if (!ride.family) limits.kickdown = true;
    limits.capacity = limits.capacity.map(n => n * (ride.drive?.grip ?? 1));
  }
  return limits;
}

// Outside a race the wheel used to lose up to half of its lock between 34 and 54 mph. Since 2026-12-24 the car steers as
// in a race at any speed (tune.mjs QUICK_ROAD): only a car that stands is handled here.
function roadInput(car, input, limits) {
  // The brake of a car that stands wins over a touch of gas. (The sim parks a car only with no gas at all: held on the hand
  // brake with 9% gas, it went sideways down a cross slope at 0.2 m/s, away from the rider at its door, Crissy Field, 2026-12-24.)
  if (!limits?.race && input?.brake > .5 && input.throttle > 0 && input.throttle < .3 && Math.abs(car.speed) < .3) return { ...input, throttle: 0 };
  return input;
}

/** The sideways hold of a braked car that stands, m/s^2: enough on a street up to about 60% steep across, less than dry tires give. */
const STANDING_HOLD = 4;
/**
 * The brake holds a standing car on a cross slope. The sim's tires answer a slow slide in proportion to its speed, and
 * the sim parks a car only under 0.3 m/s: on a street over about 12% steep across, the two meet above that, and a car
 * that Ride along's driver stopped there went on down the slope, onto the sidewalk (a pickup at Crissy Field, 2026-12-24).
 * A car driven by hand has the quicker tires and always held. A race car keeps its own rules.
 */
export function holdStanding(car, input, limits, traction, dt) {
  if (limits?.race || car.grounded === false || !car.lateral || Math.abs(car.lateral) > 1 || Math.abs(car.speed) >= .3) return car;
  if (!((input?.brake ?? 0) > .5) || Math.abs(input.throttle ?? 0) >= .05) return car;
  const less = STANDING_HOLD * Math.min(1, traction ?? 1) * dt;
  return { ...car, lateral: Math.sign(car.lateral) * Math.max(0, Math.abs(car.lateral) - less) };
}

/** The player's car slides past a corner it catches by at most this much sideways, m (reference-driving.ts `slip`): a third of its width. */
const SLIP_M = .6;
/** What the player's car feels of a blow with another car, and how much harder that one is thrown (reference-driving.ts `plow`). */
const PLOW = Object.freeze({ felt: .3, throws: 1.35, aside: .15 });

/**
 * The car and its springs one tick on: the sim's car step with these limits, then soft-ground
 * drag and the suspension. Returns { car, suspension, advanced } (`advanced`: the sim's car
 * before drag and springs, for fares and collision feedback).
 * The crash (suspension.mjs TUMBLE): a big hit this tick starts a tumble; while the car tumbles
 * the controls do nothing (the tyres hold nothing either: the suspension gives them no load).
 */
export function stepCarBody({ world, car, input, obstacles = [], contacts = [], suspension, dimensions, limits, roadFeel, tireHeight, dt, player = false, wild = player, wrecked = false, rideSurface = undefined }) {
  // (`player`: the car the player drives. In a race too it takes a car hit as its own change of speed and rights
  // itself where it lies, as outside a race (owner, 2026-12-04: "we shouldn't be so quick to press reset if you hit
  // a car"); the rivals keep the closing speed and the put-back on the course line.)
  // (`wild`: that car slips past corners, flies crooked, lands heavy and rolls as a whole body. The small phone race turns
  // it off: it throws its cars by itself.)
  const raceRules = Boolean(limits?.race) && !player;
  const before = car;
  const controls = suspension.tumble ? IDLE : roadInput(car, input, limits);
  const advanced = holdStanding(advanceCab(world, car, controls, obstacles, contacts, Math.min(1, suspension.traction), dimensions, wild && limits ? { ...limits, slip: SLIP_M, plow: PLOW } : limits, rideSurface), controls, limits, suspension.traction, dt);
  // (the ground itself, for the flight, the landing and a rollover: a truck's ramp too)
  const ground = (x, z) => { const h = surfaceHeight(world, x, z, car.y + ROOF_STEP_M); return rideSurface ? rideSurface({ h, slopeF: 0, slopeR: 0 }, x, z, car.heading, car.y).h : h; };
  const stepped = stepCurb(rollingResistance(advanced, roadFeel, dt), suspension, tireHeight, dt, before, player && !wild ? null : { ground, player: wild, wrecked, closed: Boolean(dimensions) });
  // (never stuck on a kerb: kerb-physics.mjs unstick)
  const next = unstick(stepped.car, stepped.suspension, input, dt);
  let springs = crashed(next.suspension, before, advanced, contacts, raceRules);
  // (a race car on its side or roof is put back on the course, not righted where it lies: suspension.mjs TUMBLE)
  if (raceRules && springs.tumble && !springs.tumble.putBack) springs = { ...springs, tumble: { ...springs.tumble, putBack: true } };
  return { car: next.car, suspension: springs, advanced };
}

/** Dry pavement under all four wheels. */
const PAVEMENT = Object.freeze({ grip: 1, drag: 0, dragRight: 0, dragRear: 0, soft: 0, wheels: Object.freeze(['pavement', 'pavement', 'pavement', 'pavement']) });
/** Ticks until a car that was just put down stands still. Its springs swing longest where the street leans most to one side: on
 *  Market Street's grid 45 left a roll of .05 degrees to come, 70 leave .01. (23 cars: 20 ms on a slow computer.) */
const REST_TICKS = 70;
/**
 * A car that was just put down, at rest: leaning as its street leans, its springs still. makeCar puts it down flat, at the
 * height of the street under its middle, and in the game it would then drop and roll onto its springs for half a second:
 * 24 cars at once at the start of a race, in full view (the owner, 2026-12-24: they bounce around too much).
 * `rideSurface`: a road over the ground, as for stepCarBody. Without it a car that is put on a bridge falls through the deck here.
 */
export function standStill({ world, car, suspension, tireHeight = () => 0, rideSurface, dt = 1 / 60 }) {
  const input = { throttle: 0, steer: 0, brake: 1, actions: 0 };
  let c = car, susp = suspension;
  for (let i = 0; i < REST_TICKS; i++) {
    ({ car: c, suspension: susp } = stepCarBody({ world, car: c, input, suspension: susp, limits: carLimits(c, susp, PAVEMENT.wheels, 0), roadFeel: PAVEMENT, tireHeight, rideSurface, dt }));
  }
  return { car: { ...c, x: car.x, z: car.z, heading: car.heading }, suspension: susp };
}

/** True when every number of a car's place and motion is a number (main.js: one that is not stops the sound, the picture and the game). */
export const wholeCar = (c) => [c.x, c.y ?? 0, c.z, c.heading, c.speed, c.lateral ?? 0, c.yawRate ?? 0, c.vy ?? 0].every(Number.isFinite);

/** The closing speed of this tick's hardest hit (m/s): a wall or a body the sim counted, or a car contact. */
export function hitClosing(before, advanced, contacts = [], race = false) {
  // (the sim's own count is a wall or a building when no body was met this tick; a person is never a
  // hit: people are dodged, and a bump is gentle)
  let closing = !contacts.length && advanced.sinceContact === 0 && advanced.hits > before.hits ? advanced.impactSpeed ?? 0 : 0;
  // (a body counts only when it was heavy enough to stop the car: a bin or a cone knocked flying is
  // never a big hit. A car that moves shares the blow: the hit counts as the change in this car's own
  // speed, not the closing speed, so a sedan struck at 25 m/s is a 16 m/s hit and a parked van, heavier,
  // a little more. A wall takes nothing and gives back a little, so it counts in full, as before.
  // A race keeps the closing speed: its flips stay as they were, for the leaderboard.)
  for (const k of contacts) {
    const dv = Math.hypot((k.j ?? 0) * (k.nx ?? 0) + (k.jt ?? 0) * (k.tx ?? 0), (k.j ?? 0) * (k.nz ?? 0) + (k.jt ?? 0) * (k.tz ?? 0)) / CAR.mass * (k.felt ?? 1);
    if (!k.person && dv >= HEAVY * (k.speed ?? 0)) closing = Math.max(closing, race ? k.speed ?? 0 : Math.min(k.speed ?? 0, dv));
  }
  return closing;
}

/** A big hit starts a tumble (a small one stays as it was). Returns the suspension. */
export function crashed(suspension, before, advanced, contacts = [], race = false) {
  if (suspension.tumble || advanced.sinceContact !== 0 || advanced.grounded === false) return suspension;
  const closing = hitClosing(before, advanced, contacts, race);
  if (closing < 1) return suspension;
  const [dx, dz] = collisionDv(before, advanced, contacts);
  const s = Math.sin(advanced.heading), k = Math.cos(advanced.heading);
  const tumble = hitTumble(closing, dx * s - dz * k, dx * k + dz * s);
  return tumble ? startTumble(suspension, { ...tumble, angle: tumble.axis === 'roll' ? suspension.roll : suspension.pitch }) : suspension;
}
