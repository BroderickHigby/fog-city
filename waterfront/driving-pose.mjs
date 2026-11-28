// The chassis, tires and chase camera share one render time between physics ticks.
export function drivingPose(before, after, previousSprings, springs, alpha) {
  const mix = (a, b) => a + (b - a) * alpha;
  const car = { ...after };
  for (const key of ['x', 'y', 'z', 'speed', 'lateral', 'steer', 'pitch', 'roll'])
    car[key] = mix(before[key], after[key]);
  const turn = after.heading - before.heading;
  car.heading = before.heading + Math.atan2(Math.sin(turn), Math.cos(turn)) * alpha;
  return {
    car,
    suspension: {
      offset: mix(previousSprings.offset, springs.offset),
      pitch: mix(previousSprings.pitch, springs.pitch),
      roll: mix(previousSprings.roll, springs.roll),
      wheels: springs.wheels.map((height, i) => mix(previousSprings.wheels[i], height)),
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
      if (height === undefined || car.grounded === false || Math.abs(y - height) > 1.5) {
        height = y; pitch = p; bank = b;
      }
      const gain = -Math.expm1(-dt * (Math.abs(car.speed) < 1 ? 13 : 5.8));
      height += (y - height) * gain;
      height = Math.max(y - .10, Math.min(y + .10, height));
      pitch += (p - pitch) * gain;
      bank += (b - bank) * gain;
      return { ...suspension, offset: height - car.y, pitch: pitch - car.pitch, roll: bank + car.roll };
    },
  };
}

// Wheel travel measured along the sprung body's up axis. The visual bump stops keep a
// hub in its arch even when a coarse curb or landing reports a large support change.
export function wheelTravel(hubHeight, archHeight, bodyUpY) {
  return Math.max(-0.115, Math.min(0.11, (hubHeight - archHeight) / Math.max(0.5, bodyUpY)));
}
