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
export function createBodyFilter() {
  let height, pitch, bank;
  return {
    reset() { height = undefined; },
    apply(car, suspension, dt) {
      const y = car.y + suspension.offset;
      const p = car.pitch + suspension.pitch;
      const b = suspension.roll - car.roll;
      // (a crash's roll is the body itself, not a road seam: shown as it is, and the filter starts from it after)
      if (height === undefined || car.grounded === false || Math.abs(y - height) > 1.5 || suspension.tumble) {
        height = y; pitch = p; bank = b;
      }
      const gain = -Math.expm1(-dt * (Math.abs(car.speed) < 1 ? 13 : 5.8));
      height += (y - height) * gain;
      height = Math.max(y - .10, Math.min(y + .10, height));
      pitch += Math.atan2(Math.sin(p - pitch), Math.cos(p - pitch)) * gain;
      bank += Math.atan2(Math.sin(b - bank), Math.cos(b - bank)) * gain;
      return { ...suspension, offset: height - car.y, pitch: pitch - car.pitch, roll: bank + car.roll };
    },
  };
}

// Wheel travel measured along the sprung body's up axis. The visual bump stops keep a
// hub in its arch even when a coarse curb or landing reports a large support change.
export function wheelTravel(hubHeight, archHeight, bodyUpY) {
  return Math.max(-0.115, Math.min(0.11, (hubHeight - archHeight) / Math.max(0.5, bodyUpY)));
}
