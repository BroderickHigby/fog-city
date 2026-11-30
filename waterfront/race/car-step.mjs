// The per-car step (race plan 2.3 and 2.4, extracted from waterfront/main.js at the start of M2),
// so the player's car and, from M4, Dax step through the same pipeline: the tyre limits from the
// suspension's wheel loads, the sim's car step (src/sim/car.ts through journey.mjs advanceCab),
// the soft-ground drag and the suspension. Pure: no three.js, no DOM. With no race tune this is
// the code main.js ran inline before, line for line.
import { advanceCab } from '../journey.mjs';
import { rollingResistance, tireContactLimits } from '../landscape/driving-surface.mjs';
import { stepCurb } from '../suspension.mjs';

/**
 * The tyre contact the sim drives with this tick.
 *  manual     the player drives the car by hand (driver mode, not in a door sequence)
 *  handbrake  the hand brake is held (Space, gamepad RB over half, the touch Drift button)
 *  kickdown   Shift's kickdown is asked for (driver mode)
 *  ride       the sports car or street family car being driven (main.js riding.view), or null
 *  tune       a race tune (waterfront/race/tune.mjs) or null for today's handling
 */
export function carLimits(car, suspension, wheels, wetness, { manual = false, handbrake = false, kickdown = false, ride = null, tune = null } = {}) {
  // A race car grips and brakes as the dry race tune in every weather (drive notes 2026-11-29,
  // item 4): the wet film keeps its spray, its sound and its tyre marks (tire-feedback.mjs reads the
  // weather's own wetness), not 12% of the tyres. Grass, sand and the wheel loads still count.
  const limits = tireContactLimits(car, suspension, wheels, tune ? 0 : wetness);
  limits.serviceBrake = !(manual && handbrake);
  limits.quickReverse = manual;
  limits.arcadeCab = limits.quickReverse;
  if (kickdown) limits.kickdown = true;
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

/**
 * The car and its springs one tick on: the sim's car step with these limits, then soft-ground
 * drag and the suspension. Returns { car, suspension, advanced } (`advanced`: the sim's car
 * before drag and springs, for fares and collision feedback).
 */
export function stepCarBody({ world, car, input, obstacles = [], contacts = [], suspension, dimensions, limits, roadFeel, tireHeight, dt }) {
  const before = car;
  const advanced = advanceCab(world, car, input, obstacles, contacts, Math.min(1, suspension.traction), dimensions, limits);
  const next = stepCurb(rollingResistance(advanced, roadFeel, dt), suspension, tireHeight, dt, before);
  return { car: next.car, suspension: next.suspension, advanced };
}
