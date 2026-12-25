// Resolve the velocity at each contact patch into the individual wheel's axes.
// Loads are measured by the sprung chassis. A sliding tyre only scuffs the
// street or displaces a film of water while it has weight on the pavement.
//
// Soft ground (turf, sand, marsh) also reports how hard each tyre works the
// soil: the share of its friction limit that the tyre spends (`work`), the
// speed at which its tread slides over the ground (`slip`), and the direction
// in which it pushes the soil (`pushX`, `pushZ`, opposite to the force that the
// ground gives the car). Turf tears at a lower shear than the tyre's friction
// limit, so a driven or cornering tyre can lift earth before the car slides.
import { wheelOffsets } from './suspension.mjs';
import { REFERENCE_DRIVE, referenceDriveSpeed, rearPivot } from '../src/sim/reference-driving.ts';
import { DT } from '../src/sim/contract.ts';

const clamp01 = (value) => Math.max(0, Math.min(1, value));
const H = DT / 2;

// Ackermann steering. Both front wheels aim around the same point on
// the rear axle. Positive steer is right, so the right wheel turns farther.
const axleSpacing = wheelOffsets[2][1] - wheelOffsets[0][1];
export function wheelSteer(steer, index) {
  if (index >= 2 || !steer) return 0;
  const slope = Math.tan(steer);
  return Math.atan(slope / (1 - wheelOffsets[index][0] * slope / axleSpacing));
}

// Project each hub's velocity along its own tread. A sideways slide scrubs
// the tyre but doesn't spin it. The outer wheels travel farther in a bend.
export function wheelRollSpeed(car, index, angle) {
  const [right, rear] = wheelOffsets[index];
  const yaw = car.yawRate ?? 0;
  return (car.speed - yaw * right) * Math.cos(angle)
    + ((car.lateral ?? 0) - yaw * rear) * Math.sin(angle);
}

// The tyre force that the pedal asks for this tick, m/s² of the whole car, as
// the reference model computes it (positive drives along the travel).
function driveDemand(car, drive, brake) {
  if (!drive || !drive.throttle || brake > 0.03) return 0;
  const forward = car.speed;
  if (forward * drive.throttle < 0) return 0;
  const next = referenceDriveSpeed(forward, drive.throttle, 0, H, drive.kickdown);
  return Math.abs((next - forward) / H + REFERENCE_DRIVE.drag * forward * Math.abs(forward));
}

/**
 * @param drive optional `{ throttle, kickdown, capacity }`: the pedal and the
 *   tyre limits from `tireContactLimits` (`capacity[i]` in m/s² of the car).
 *   Without it, only cornering load and sliding work the soil.
 */
export function tireFeedback(car, suspension, brake, wetness, surfaces, drive) {
  const sin = Math.sin(car.heading),
    cos = Math.cos(car.heading);
  const loads = wheelOffsets.map((_, i) => (car.grounded ? Math.max(0, suspension.normalLoad[i]) : 0));
  const totalLoad = loads.reduce((sum, n) => sum + n, 0) || 1;
  const demand = driveDemand(car, drive, brake);
  // Centripetal and drive force share out across the tyres by their load.
  const cornering = car.speed * car.yawRate;
  const turnsAbout = drive?.quick?.follow || (drive?.race?.driftPivot && !drive.race.drift) ? rearPivot(car.speed) : 0;
  return wheelOffsets.map(([right, rear], index) => {
    const x = car.x + cos * right - sin * rear;
    const z = car.z + sin * right + cos * rear;
    const forward = car.speed - car.yawRate * right;
    // (at town speeds the car turns about its rear axle, src/sim/reference-driving.ts rearPivot: the rear wheels roll)
    const lateral = car.lateral - car.yawRate * (rear - turnsAbout);
    const surface = surfaces?.[index] ?? 'pavement',
      paved = surface === 'pavement';
    const steering = wheelSteer(car.steer, index);
    const scrub = Math.abs(lateral * Math.cos(steering) - forward * Math.sin(steering));
    const speed = Math.hypot(forward, lateral);
    const load = car.grounded ? clamp01(suspension.normalLoad[index]) : 0;
    // Below walking speed a wheel can pivot without laying a stripe. The
    // game's handbrake releases the rear axle's grip under braking and steer.
    const locked = index >= 2 ? clamp01(brake) * clamp01((0.9 - car.grip) / 0.7) * Math.abs(forward) : 0;
    const slide = Math.max(scrub, locked);
    const sound = clamp01((slide - 0.8) / 6) * clamp01((speed - 2) / 5) * load;
    // The force on this tyre (body axes, m/s² of the car) and its limit.
    const share = loads[index] / totalLoad;
    const pushForward = Math.sign(car.speed || 1) * demand * share;
    const pushRight = cornering * share;
    const limit = drive?.capacity?.[index] ?? 0;
    const asked = Math.hypot(pushForward, pushRight);
    const work = loads[index] > 0 ? (limit > 0 ? clamp01(asked / limit) : asked > 0 ? 1 : 0) : 0;
    // Past the limit the driven tread spins over the ground; a sideways slide
    // and a locked wheel drag it. The brush model gives a small creep below.
    const excess = limit > 0 && asked > limit ? (asked - limit) / asked : 0;
    const spin = 0.06 * work * work * speed + excess * (2.5 + 0.6 * speed);
    const slip = loads[index] > 0 ? Math.max(slide, spin) : 0;
    // The soil takes the opposite of the force on the car. Sliding pushes it
    // along the tread's own velocity over the ground.
    let px = -(sin * pushForward + cos * pushRight),
      pz = -(-cos * pushForward + sin * pushRight);
    const plough = slide > spin;
    if (plough) {
      px = sin * (forward * (index >= 2 && locked > scrub ? 1 : 0)) + cos * lateral;
      pz = -cos * (forward * (index >= 2 && locked > scrub ? 1 : 0)) + sin * lateral;
    }
    const push = Math.hypot(px, pz);
    const movingLoad = clamp01((speed - 5) / 13) * load;
    const spray = paved && wetness > 0 && movingLoad > 0
      ? wetness * movingLoad * (drive?.puddleAt ? drive.puddleAt(x, z, car.y) : 1)
      : 0;
    return {
      x, z,
      vx: sin * forward + cos * lateral,
      vz: -cos * forward + sin * lateral,
      surface,
      compression: paved ? 0 : load * clamp01((speed - 0.35) / 2),
      rubber:
        Number(paved) *
        clamp01((slide - 1.8) / 5) *
        clamp01((speed - 3) / 4) *
        load *
        (1 - 0.66 * wetness),
      spray,
      sound: sound * (paved ? 1 : 0.26),
      load,
      work,
      slip,
      plough: loads[index] > 0 && plough && slide > 0.35,
      pushX: push > 1e-6 ? px / push : 0,
      pushZ: push > 1e-6 ? pz / push : 0,
    };
  });
}
