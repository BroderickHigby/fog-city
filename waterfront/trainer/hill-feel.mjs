// The hill the legs feel on a smart trainer: the street's grade under the wheels, smoothed over the road ridden.
//
// The car's pitch comes from a plane through its four wheels (vehicle-ground.mjs), so a kerb, a gutter, a junction's
// crown or a seam tips it for a frame or two by far more than the street climbs. The trainer takes a new grade only
// every 1.2 s (bluetooth.mjs), so sending the pitch of the moment caught those spikes and dips at random and held
// them: a climb went easy for a second, then hard again. Here the grade follows the distance ridden, not the time:
// - each frame's pitch, clamped to what a street can be, moves the felt grade by the share of HILL_M just ridden;
// - stopped or crawling, the felt grade stays (a car at a light on a hill is still on the hill);
// - riding backwards turns the slope round; a jump of more than JUMP_M (a respawn, a teleport) starts afresh.

export const HILL_M = 18;            // metres of road over which the felt grade catches up (about two thirds of the way)
export const SPIKE = 0.3;            // a pitch past ±30 % is a kerb or a bump, not a street: clamped there
export const JUMP_M = 6;             // moved further than this in one frame: not ridden, started afresh

export function createHillFeel({ length = HILL_M } = {}) {
  let felt = 0, last = null;
  return {
    /** One frame: `car` has x, z, heading (rad, clockwise from north) and pitch (rad, nose up). Gives the felt grade. */
    step(car) {
      if (!car || !Number.isFinite(car.x) || !Number.isFinite(car.z)) return felt;
      const slope = Math.max(-SPIKE, Math.min(SPIKE, Math.tan(car.pitch ?? 0)));
      if (!last) { last = { x: car.x, z: car.z }; felt = slope; return felt; }
      const dx = car.x - last.x, dz = car.z - last.z, ds = Math.hypot(dx, dz);
      last = { x: car.x, z: car.z };
      if (ds > JUMP_M) { felt = slope; return felt; }
      if (ds < 1e-4) return felt;
      // (forward is +sin(heading) east, −cos(heading) south: going backwards, the nose-up pitch is a descent)
      const forward = dx * Math.sin(car.heading ?? 0) - dz * Math.cos(car.heading ?? 0) >= 0 ? 1 : -1;
      felt += (slope * forward - felt) * (1 - Math.exp(-ds / length));
      return felt;
    },
    get grade() { return felt; },
    reset() { felt = 0; last = null; },
  };
}
