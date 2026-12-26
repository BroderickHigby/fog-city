// A real wreck and the way back (owner, 2026-12-25: "make the crash extremely realistic ... the car breaks and crumbles,
// but then we reset, and then the whole car just blinks three times and it's back in the place that it was supposed to
// be"). A hard crash, or a roll past half a turn, ends the car: it rolls until it lies still, with no hand on the wheel.
// A moment later it is whole again on the road and blinks three times; until the blinking ends no car can hit it.
// A smaller hit only leaves its dents. Pure and deterministic: no DOM, no clock. index.js runs it.
export const BACK = Object.freeze({
  from: 18, turned: Math.PI, // m/s of speed lost at once (40 mph); rad rolled
  slow: 1, still: 1.2, most: 6, // m/s: it lies still; s it lies there; s after the crash at the latest
  blinks: 3, off: .16, on: .24, // s gone and s seen, each time (seen first: the whole car is there at once, no moment of an empty street)
  overlap: 3.2, longer: 2.5, // m: a car this near when the blinking ends still cannot hit it, for this many s at most
});
const SHOW = BACK.blinks * (BACK.off + BACK.on);

export function createBack() {
  let phase = 'drive', t = 0, still = 0, wrecks = 0;
  return {
    /** One tick: `hit` m/s of speed lost now, `turned` rad this roll has turned, `speed` m/s. */
    step({ hit = 0, turned = 0, speed = 0, dt }) {
      t += dt;
      if (phase === 'drive') {
        if (hit >= BACK.from || turned >= BACK.turned) { phase = 'wreck'; t = 0; still = 0; wrecks++; }
      } else if (phase === 'wreck') still = speed < BACK.slow ? still + dt : 0;
      else if (t >= SHOW + BACK.longer) phase = 'drive';
    },
    /** The car is a wreck: it does not answer the controls. */
    wrecked: () => phase === 'wreck',
    /** Time to put it back on the road. */
    due: () => phase === 'wreck' && (still >= BACK.still || t >= BACK.most),
    /** It stands on the road again: it starts to blink, if it was a wreck. */
    whole() { if (phase === 'wreck') { phase = 'blink'; t = 0; } },
    /** Seen in this frame? */
    seen: () => phase !== 'blink' || t >= SHOW || t % (BACK.off + BACK.on) < BACK.on,
    /** The obstacles that can touch the car now: while it blinks, and while a car still stands in it, no car can. */
    clear(obstacles, car) {
      if (phase !== 'blink') return obstacles;
      const cars = (c) => c.body && !c.person && c.body.breakSpeed === undefined;
      if (t >= SHOW && !obstacles.some((c) => cars(c) && Math.hypot(c.x - car.x, c.z - car.z) < BACK.overlap)) { phase = 'drive'; return obstacles; }
      return obstacles.filter((c) => !cars(c));
    },
    phase: () => phase,
    count: () => wrecks,
  };
}
