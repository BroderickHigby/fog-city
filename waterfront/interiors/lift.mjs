// A lift in a house: a walker who steps into the car stands in the dark for a moment and is at the other stop. The
// numbers only (Node runs it in the tests); main.js moves the walker and draws the dark.
import { meshGroundHeight } from '../../src/sim/world.ts';

export const RIDE = Object.freeze({ half: .95, wait: .35, dark: .45, open: .45 }); // m from the middle of the car, then seconds

/** `step(dt, walker)` each tick: null away from a ride, else { dark: 0 to 1, foot? }; `foot` comes once, in the dark. */
export function createLifts(houses, world) {
  let ride = null, waits = 0, ready = true; // (ready: the walker has been out of the car since the last ride)
  const stopAt = (p) => {
    for (const house of houses) {
      if (!house.near(p.x, p.z)) continue;
      const [u, v] = house.toPlan(p.x, p.z), base = house.ground ?? meshGroundHeight(world, house.at.x, house.at.z);
      const stop = house.lift.findIndex((s) => Math.abs(u - s.at[0]) < RIDE.half && Math.abs(v - s.at[1]) < RIDE.half && Math.abs(p.y - base - s.floor) < 1);
      if (stop >= 0) return { house, stop, base };
    }
    return null;
  };
  function arrive({ house, stop, base }) {
    const to = house.lift[(stop + 1) % house.lift.length], [x, z] = house.toWorld(...to.at), [ox, oz] = house.toWorld(to.at[0] + to.out[0], to.at[1] + to.out[1]);
    return { x, y: base + to.floor, z, heading: Math.atan2(ox - x, z - oz) };
  }
  return { step(dt, walker) {
    if (ride) {
      if (!walker) { ride = null; return null; }
      const before = ride.t;
      ride.t += dt;
      const { t } = ride, dark = t < RIDE.dark ? t / RIDE.dark : 1 - (t - RIDE.dark) / RIDE.open;
      const foot = before < RIDE.dark && t >= RIDE.dark ? arrive(ride) : undefined;
      if (t >= RIDE.dark + RIDE.open) { ride = null; return { dark: 0 }; }
      return { dark: Math.max(0, dark), foot };
    }
    const here = walker && stopAt(walker);
    if (!here) { ready = true; waits = 0; return null; }
    if (!ready || !walker.grounded || (waits += dt) < RIDE.wait) return null;
    ride = { ...here, t: 0 }; ready = false; waits = 0;
    return { dark: 0 };
  } };
}
