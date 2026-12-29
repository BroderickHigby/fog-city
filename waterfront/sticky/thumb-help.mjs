// S6: one-thumb phone driving. With one thumb on the steering pad and no pedal held, the taxi keeps
// its own gentle gas (it does not sit still waiting for a second thumb), and the steering gets help:
// while the thumb is near the middle the wheel follows the street's line, so a small thumb steers
// a straight street; a real thumb turn always wins. Pure.
export const HELP = Object.freeze({ cruise: 13, gas: .45, heading: 1.4, offset: .06, max: .35, thumb: .25 });
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/**
 * input: the touch input this tick ({ steer, throttle, brake, ... }); ctx: { speed (m/s), heading
 * (the car's), road ({ heading, d (m right of the route), lane (m) } or null), thumb (the steering
 * target the finger holds, -1..1), pedals (true while a pedal button is held), held (false when no thumb is on
 * the screen: no help gas then), racing }.
 */
export function thumbHelp(input, { speed = 0, heading = 0, road = null, thumb = 0, pedals = false, held = true, racing = false } = {}) {
  let { steer = 0, throttle = 0, brake = 0 } = input;
  // gas: one thumb on the pad and no pedal, up to a city pace (a race already has its own gas). A negative
  // throttle is the drive stick pulled down at a stop: reverse, which the help gas must not overrule.
  if (held && !pedals && !racing && !brake && throttle >= 0 && speed < HELP.cruise) throttle = Math.max(throttle, clamp((HELP.cruise - speed) * .2, 0, HELP.gas));
  // steering: toward the street's line, fading out as the thumb turns
  if (road && speed > 2) {
    const err = Math.atan2(Math.sin(road.heading - heading), Math.cos(road.heading - heading));
    // (a car facing far off the street's line is turning into another street: no help)
    if (Math.abs(err) < .7) {
      const want = clamp(err * HELP.heading - ((road.d ?? 0) - (road.lane ?? 0)) * HELP.offset, -HELP.max, HELP.max);
      const share = 1 - clamp(Math.abs(thumb) / HELP.thumb, 0, 1);
      steer = clamp(steer + want * share, -1, 1);
    }
  }
  return { ...input, steer, throttle };
}

const PEDALS = Object.freeze(['w', 's', 'brake', 'shift', 'drift']);
/**
 * The touch controls (touch-driving.mjs bindTouchDriving) with this help on: `touch` itself is changed, because the game
 * holds it. `now`: () => ({ heading, road }), the car's heading and its street.
 */
export function withThumbHelp(touch, now) {
  const sample = touch.sample.bind(touch);
  // (all that the game asks with goes on to the sticks. Until 2026-12-29 the burst did not: Boost on the street burned a
  // bottle and showed its flame, and the car only rolled)
  touch.sample = (speed, dt, racing = false, ...more) => {
    const input = sample(speed, dt, racing, ...more), { heading, road } = now();
    return thumbHelp(input, { speed, heading, road, thumb: input.steer, pedals: PEDALS.some((k) => touch.has(k)), held: touch.active, racing });
  };
  return touch;
}
