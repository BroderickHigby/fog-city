import { gradeAtRest } from './vehicle-ground.mjs';

// The chassis, tires and chase camera share one render time between physics ticks.
export function drivingPose(before, after, previousSprings, springs, alpha, surface) {
  // Seed the body filter with the actual grade, avoiding a one-frame kick
  // when the first physics tick supplies the previously missing pitch/roll.
  if (surface && !springs.tumble && !previousSprings.tumble) {
    before = gradeAtRest(before, surface);
    after = gradeAtRest(after, surface);
  }
  const mix = (a, b) => a + (b - a) * alpha;
  const car = { ...after };
  for (const key of ['x', 'y', 'z', 'speed', 'lateral', 'steer', 'pitch', 'roll'])
    car[key] = mix(before[key], after[key]);
  const turn = after.heading - before.heading;
  car.heading = before.heading + Math.atan2(Math.sin(turn), Math.cos(turn)) * alpha;
  // (a body rolling over in a crash, suspension.mjs tumble, crosses +-pi: it turns the short way)
  const turnMix = (a, b) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * alpha;
  return {
    car,
    suspension: {
      offset: mix(previousSprings.offset, springs.offset),
      pitch: turnMix(previousSprings.pitch, springs.pitch),
      roll: turnMix(previousSprings.roll, springs.roll),
      wheels: springs.wheels.map((height, i) => mix(previousSprings.wheels[i], height)),
      ...(springs.tumble ? { tumble: true } : {}),
    },
  };
}

// Isolate the sprung body from short road seams while the wheels keep their sampled contact.
// The drawn body is a weight on a spring and a damper over the simulated one. On a steady grade it has no lag, so
// it keeps its height over the wheels. Before, a plain low-pass held the body up to 10 cm low on every climb and
// high on every descent, and it knocked against that 10 cm limit where the grade changed or on a curb.
export const BODY_FILTER = Object.freeze({
  spring: 120, damper: 18, // per s^2 and per s
  firm: .06, // m: the spring doubles its rate at this distance, so a big step does not leave the wheels behind
  // Dive, squat and roll (per s, driving and under 1 m/s): the body leans as the driver brakes or turns, not after.
  tilt: 16, crawl: 16,
});
export function createBodyFilter() {
  let height, rise, last, pitch, bank;
  const toward = (from, to) => Math.atan2(Math.sin(to - from), Math.cos(to - from));
  return {
    reset() { height = undefined; },
    apply(car, suspension, dt) {
      const y = car.y + suspension.offset;
      const p = car.pitch + suspension.pitch;
      const b = suspension.roll - car.roll;
      // (a crash's roll is the body itself, not a road seam: shown as it is, and the filter starts from it after)
      if (height === undefined || car.grounded === false || Math.abs(y - height) > 1.5 || suspension.tumble) {
        height = last = y; rise = car.vy ?? 0; pitch = p; bank = b;
      }
      const steps = Math.max(1, Math.ceil(dt * 120)), h = dt / steps, target = dt > 0 ? (y - last) / dt : 0;
      for (let i = 1; i <= steps; i++) {
        const behind = last + target * h * (i - 1) - height, stiff = 1 + (behind / BODY_FILTER.firm) ** 2;
        rise += (BODY_FILTER.spring * stiff * behind + BODY_FILTER.damper * (target - rise)) * h;
        height += rise * h;
      }
      last = y;
      const tilt = -Math.expm1(-dt * (Math.abs(car.speed) < 1 ? BODY_FILTER.crawl : BODY_FILTER.tilt));
      pitch += toward(pitch, p) * tilt;
      bank += toward(bank, b) * tilt;
      return { ...suspension, offset: height - car.y, pitch: pitch - car.pitch, roll: bank + car.roll };
    },
  };
}

// Wheel travel measured along the sprung body's up axis. The visual bump stops keep a
// hub in its arch even when a coarse curb or landing reports a large support change.
export function wheelTravel(hubHeight, archHeight, bodyUpY) {
  return Math.max(-0.115, Math.min(0.11, (hubHeight - archHeight) / Math.max(0.5, bodyUpY)));
}
