import { distanceText } from '../units.mjs';
// Getting into any vehicle: one rule for in and out. Pure helpers, no three.js or DOM.
//
// F (E as a second key) gets the walker into the nearest vehicle and the driver out of the
// current one. promptFor() says what F does right now; pickTarget() chooses the vehicle F uses;
// familyDrive() gives a street family its handling and camera numbers from its mass and size.

/** Speed (m/s) under which a traffic car can be taken and a streetcar boarded or left. */
export const TAKE_SPEED = 2;
/** Speed (m/s) under which a car can be left (the taxi's own rule, waterfront/on-foot.js). */
export const STOP_SPEED = 0.4;
/** Reach (m) from the walker to a vehicle body. */
export const REACH = 2.5;
/** How far (m) the on-foot guide looks for a car the player can drive. */
export const GUIDE_RANGE = 60;

const NAMES = {
  'compact-hatch': 'compact hatch',
  sedan: 'sedan',
  'utility-suv': 'utility SUV',
  'short-pickup': 'pickup',
  'cargo-van': 'cargo van',
  'cargo-van-rack': 'cargo van',
  'surf-wagon': 'surf wagon',
  'service-van': 'service van',
  'bay-fastback': 'Bay Fastback',
  'bay-crossover': 'Bay Crossover',
};
/** A street family's plain name ("sedan"). */
export function familyName(id) {
  return NAMES[id] ?? String(id).replace(/-/g, ' ');
}

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
/** The taxi's reference numbers: its curb mass (kg), length and height (m). */
export const TAXI_REF = Object.freeze({ mass: 1600, lengthM: 4.6, heightM: 1.5 });

/**
 * Handling and camera numbers for a street family model ({ mass, lengthM, heightM, dimensions }):
 * heavier cars pull less hard and grip a little less; longer and taller cars set a longer, higher chase rig.
 * The grip differs by 6% at most: every car turns quickly (owner, 2026-12-25; race/driving-wishes.spec-node.mjs).
 */
export function familyDrive(model) {
  const mass = model.mass ?? TAXI_REF.mass;
  const length = model.lengthM ?? TAXI_REF.lengthM, height = model.heightM ?? TAXI_REF.heightM;
  const power = +clamp(Math.pow(TAXI_REF.mass / mass, 0.8), 0.55, 1.12).toFixed(3);
  const grip = +clamp(1 - (mass - TAXI_REF.mass) / 12000, 0.94, 1.04).toFixed(3);
  const tall = clamp(height / TAXI_REF.heightM, 1, 1.6);
  return {
    mass, power, grip,
    dimensions: model.dimensions ?? null,
    chase: { boom: +clamp(length / TAXI_REF.lengthM, 0.95, 1.3).toFixed(3), rise: +tall.toFixed(3), aim: +(1.43 * tall).toFixed(3) },
    eye: +Math.max(1.1, height - 0.28).toFixed(3),
  };
}

/** The nearest candidate ({ kind, d, ... }) within reach, or null. Ties go to the earlier one. */
export function pickTarget(candidates, reach = REACH) {
  let best = null;
  for (const c of candidates) if (c && c.d <= reach && (!best || c.d < best.d)) best = c;
  return best;
}

/**
 * What F does right now. state: { onFoot, target, vehicle, speed, busy }
 *   onFoot: the player walks; target: pickTarget() result; vehicle: 'taxi' | 'car' | 'tram';
 *   speed: the vehicle's speed (m/s); busy: a door sequence plays.
 * Returns { label, action } where action is null when F does nothing now.
 */
export function promptFor({ onFoot, target = null, vehicle = 'taxi', speed = 0, busy = false, name = '', guide = '' }) {
  if (busy) return { label: '', action: null };
  if (onFoot) {
    // Nothing in reach: the on-foot guide (footGuide) says what is near, never a promise F can't keep.
    if (!target) return { label: guide, action: null };
    if (target.kind === 'taxi') return { label: 'F · Get in', action: 'enter' };
    if (target.kind === 'tram') return { label: 'F · Board the streetcar', action: 'board' };
    if (target.kind === 'cable') return { label: 'F · Hop on the cable car', action: 'board' };
    if (target.kind === 'traffic' || target.occupied) return { label: 'F · Take this car', action: 'take' };
    return { label: 'F · Drive the ' + (target.name || 'car'), action: 'enter' };
  }
  // A cable car (waterfront/cable-car): 'cable' rides the running board, 'grip' holds the grip.
  if (vehicle === 'cable' || vehicle === 'grip') {
    const keys = vehicle === 'grip' ? 'W grip · S brake · H bell' : 'W takes the grip · H bell';
    if (Math.abs(speed) >= TAKE_SPEED) return { label: 'Hold on · ' + keys, action: null };
    return { label: 'F · Step off · ' + keys, action: 'leave' };
  }
  const limit = vehicle === 'tram' ? TAKE_SPEED : STOP_SPEED;
  // (a car is left at any speed: waterfront/bail)
  if (Math.abs(speed) > limit) return vehicle === 'tram' ? { label: 'Slow down to get off', action: null } : { label: 'F · Jump out', action: 'jump' };
  return { label: vehicle === 'tram' ? 'F · Get off' : 'F · Get out', action: 'leave' };
}

const metres = (d) => distanceText(Math.max(1, d));
/**
 * What to do next on foot when F has nothing in reach. Only names things that work:
 *   drivable: the nearest car the player can drive ({ name, d }), marked with the gold ring;
 *   taxi: metres to the player's parked taxi; fare: a fare is underway; racing: a race runs.
 * With no car near it says nothing: the street card's line ("Your car · 400 ft", instruments.js) shows already.
 * Cars parked along the kerb can be driven too (street-life kerb-cars): the nearest one gets the ring.
 */
export function footGuide({ drivable = null, taxi = null, fare = false, racing = false } = {}) {
  if (racing) return '';
  if (fare && taxi !== null) return 'Your fare is waiting · walk back to your car · ' + metres(taxi);
  if (drivable) return 'Gold ring: a ' + (drivable.name || 'car') + ' you can drive · ' + metres(drivable.d);
  return '';
}

/**
 * The rider's speed lever after one tick. arrived: the car has just stopped at a platform. The lever goes to 0
 * there, so the car stays with its doors open, and a W that is still held down counts only after it is let go.
 * Returns { setting, latched }.
 */
export function tramLever({ setting, latched = false }, { up, down, arrived = false }, dt, max) {
  if (arrived) return { setting: 0, latched: Boolean(up) };
  latched = latched && Boolean(up);
  return { setting: tramSetting(setting, up && !latched, down, dt, max), latched };
}

/** The streetcar's speed setting after one tick: W raises it, S lowers it (m/s per second). */
export function tramSetting(setting, up, down, dt, max, rate = 2.4) {
  return clamp(setting + (Number(Boolean(up)) - Number(Boolean(down))) * rate * dt, 0, max);
}
