// The thump at the end of a jump: the body comes down hard on its springs, the camera gets one short knock, dust jumps
// out from under the tires (and sparks off the floor at a hard one: race/fx.js thump), and the sound goes deep
// (contact-effects/kerb-sounds.mjs). The driver stays in, and nothing here steers or slows the car: the sim never
// reads it. Pure: no three.js, no DOM, no clock.
export const TOUCHDOWN = Object.freeze({
  air: .3, // s: a shorter hop is a bump, not a jump
  fall: Object.freeze([1.5, 9]), // m/s down onto the road: a soft landing, and a hard one
  least: .25, // how strong the softest landing of a real jump is (0 to 1)
  // The body goes down over its wheels by `dip` m (soft, hard) and back, deepest after `down` s; the arches end at `stop` m.
  dip: Object.freeze([.05, .1]), down: .075, stop: .108,
  // The camera's knock, in degrees (soft, hard): a nod, then a shake that is over after `shakeSeconds`.
  shake: Object.freeze([.35, 1.3]), shakeSeconds: .38, fade: .1, hz: 10,
  sparks: .5, // from this strength on the floor strikes sparks
});
const T = TOUCHDOWN;
const between = ([a, b], k) => a + (b - a) * k;

/** How strong a landing is, 0 (no thump) to 1. `air`: s off the road; `fall`: the car's landingSpeed. */
export function strengthOf(air, fall) {
  if (!(air >= T.air) || !(fall > 0)) return 0;
  return Math.max(T.least, Math.min(1, (fall - T.fall[0]) / (T.fall[1] - T.fall[0])));
}

export function createTouchdown() {
  let air = 0, strength = 0, age = Infinity, count = 0;
  return {
    /** One sim tick. Returns the strength of a landing in this tick, else 0. `off`: the car is a wreck, or nobody drives it. */
    tick(car, dt, off = false) {
      if (car.grounded === false) { air += dt; return 0; }
      const hit = off ? 0 : strengthOf(air, car.landingSpeed ?? 0);
      air = 0;
      if (hit) { strength = hit; age = 0; count++; }
      return hit;
    },
    /** One drawn frame. */
    frame(dt) { age += dt; },
    /** The drawn springs with the body pressed down, never past the arches. */
    press(springs) {
      const x = age / T.down;
      if (!(x < 9) || springs.tumble) return springs;
      const wheels = springs.wheels ? springs.wheels.reduce((a, b) => a + b, 0) / springs.wheels.length : 0;
      const want = springs.offset - between(T.dip, strength) * x * Math.exp(1 - x);
      return { ...springs, offset: Math.min(springs.offset, Math.max(want, wheels - T.stop)) };
    },
    /** The camera's knock now: { x, z } in radians (nose down, and to the side), or null. */
    shake(reduced = false) {
      if (reduced || !(age < T.shakeSeconds)) return null;
      const a = between(T.shake, strength) * Math.PI / 180 * Math.exp(-age / T.fade) * (1 - age / T.shakeSeconds), w = age * T.hz * 2 * Math.PI;
      return { x: -a * Math.sin(w), z: a * .45 * Math.sin(w * 1.37) };
    },
    clear() { air = 0; age = Infinity; },
    info: () => ({ count, strength, age: age === Infinity ? null : age }),
  };
}
