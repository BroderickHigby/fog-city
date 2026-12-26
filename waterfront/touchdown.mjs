// The thump at the end of a jump: the body comes down hard on its springs, the camera gets one short knock, dust jumps
// out from under the tires (and sparks off the floor at a hard one: race/fx.js thump), and the sound goes deep
// (contact-effects/kerb-sounds.mjs). The driver stays in, and nothing here steers or slows the car: the sim never
// reads it. Pure: no three.js, no DOM, no clock.
// Since 2026-12-25 the body also moves in the air like something heavy (issue 582): it leans to the side it will land on, its nose
// dips as it falls and meets the road first, then the tail drops. One deep squat, one small rebound, and it is still.
// Drawn only, like all of this.
import { within } from './driving-pose.mjs';
import { wheelOffsets } from './suspension.mjs';

export const TOUCHDOWN = Object.freeze({
  air: .3, // s: a shorter hop is a bump, not a jump
  fall: Object.freeze([1.5, 9]), // m/s down onto the road: a soft landing, and a hard one
  least: .25, // how strong the softest landing of a real jump is (0 to 1)
  // The body goes down over its wheels by `dip` m (soft, hard), up over its place once by a tenth of that, and rests: a swing of
  // `beat` a second that loses nearly all in half a turn (`ease`). On top of the car's own springs, never past the arches.
  dip: Object.freeze([.085, .13]), beat: 1.7, ease: .75, again: .3, stop: .115, // (m: where the arches end)
  // The body's own motion in the air, degrees: the nose goes `up` as it leaves (its top at the share `turn` of the flight), then
  // `nod` down, all the way to the road; and a `lean` with the share `set` left. Full from a flight of `whole` s, none under `air`.
  up: 9, nod: 12, turn: .32, lean: 10, set: .3, whole: .6,
  // The tail comes down (and the lean goes) in `drop` s; the front dives `kick` degrees more on its springs with the squat.
  drop: .2, kick: Object.freeze([1.5, 3.5]),
  slack: .07, // m: a diving body may lift the tires at one end this far off the road
  still: .33, // the share of all this for a player who asks for less motion, and for a view from inside the car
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

const DEG = Math.PI / 180, clamp01 = (v) => Math.max(0, Math.min(1, v));
const smooth = (v) => { const k = clamp01(v); return k * k * (3 - 2 * k); };
/** The squat after `t` s, as a share of its depth. */
const squat = (t) => Math.exp(-T.ease * T.beat * 2 * Math.PI * t) * Math.sin(T.beat * 2 * Math.PI * t);
/** Nose (up is positive) and lean, degrees, at the share `s` (0 to 1) of a flight. */
export function airborne(s) {
  return { nose: T.up * smooth(s / T.turn) - (T.up + T.nod) * smooth(.8 * (s - T.turn) / (1 - T.turn)) / smooth(.8), // (still going down at the touch)
    lean: T.lean * (smooth(s * 2) - (1 - T.set) * smooth(s * 2 - 1)) };
}

export function createTouchdown() {
  let air = 0, strength = 0, age = Infinity, count = 0, flight = null, nose = 0, lean = 0;
  const pose = () => {
    if (!flight) return;
    const at = airborne(clamp01(flight.at + (1 - flight.at) * flight.since / Math.max(.02, flight.left)));
    nose = at.nose * flight.size; lean = at.lean * flight.size * flight.side;
  };
  return {
    /** One sim tick. Returns the strength of a landing in this tick, else 0. `off`: the car is a wreck, or nobody drives it. `fly`: the springs' flight (flight.mjs). */
    tick(car, dt, off = false, fly = null) {
      if (off) { flight = null; nose = lean = 0; age = Infinity; }
      if (car.grounded === false) {
        air += dt;
        if (!off && fly?.big) {
          // (the coming landing is known to 0.05 s: the share of the flight only ever grows, with no steps)
          const at = flight?.at ?? 0;
          flight = { at: at + (1 - at) * Math.min(1, dt / Math.max(dt, fly.left)), left: fly.left, since: 0, size: flight?.size ?? clamp01((fly.lasts - T.air) / (T.whole - T.air)), side: Math.sign(-(fly.crook?.bank ?? 0)) || 1 };
          age = Infinity; pose();
        }
        return 0;
      }
      const hit = off ? 0 : strengthOf(air, car.landingSpeed ?? 0);
      if (hit || flight) {
        // (a second touch while the tail still drops goes on from there)
        if (!flight) { const left = 1 - smooth(age / T.drop); nose *= left; lean *= left; }
        age = 0; strength = hit;
      }
      air = 0; flight = null;
      if (hit) count++;
      return hit;
    },
    /** One drawn frame. */
    frame(dt) { age += dt; if (flight) { flight.since += dt; pose(); } },
    /** The drawn springs with the body's own motion in the air and at the landing, never past the arches. `quiet`: less of it. */
    press(springs, quiet = false) {
      if (springs.tumble || (!flight && !(age < 2))) return springs;
      const share = quiet ? T.still : 1;
      // (the wheels hang from the body and turn with it: in the air, and until the tail is down)
      const left = flight ? 1 : 1 - smooth(age / T.drop), pitch = nose * left * DEG * share, roll = lean * left * DEG * share;
      const turned = (s) => ({ ...s, pitch: s.pitch + pitch, roll: s.roll + roll, wheels: s.wheels?.map((h, i) => h + wheelOffsets[i][0] * roll - wheelOffsets[i][1] * pitch) });
      if (flight) return turned(springs);
      // (first the squat, as deep as the arches allow; then the dive of the nose in what is left)
      const sunk = strength ? squat(age) / PEAK * share : 0;
      const low = { ...springs, offset: springs.offset - between(T.dip, strength) * sunk };
      if (springs.wheels) {
        const mid = springs.wheels.reduce((a, b) => a + b, 0) / springs.wheels.length;
        low.offset = Math.min(Math.max(low.offset, Math.min(springs.offset, mid - T.stop)), Math.max(springs.offset, mid + T.stop));
        // (a heavy body hardly comes up again: of what the springs throw it over its place, the share `again` is left)
        if (strength && low.offset > mid) low.offset = mid + (low.offset - mid) * (1 - (1 - T.again) * share * (1 - smooth((age - 1) / .8)));
      }
      const more = { offset: low.offset, pitch: low.pitch - between(T.kick, strength) * sunk * DEG, roll: low.roll };
      const fits = springs.wheels ? within(springs.wheels, low, more, T.slack) : 1;
      return turned({ ...low, pitch: low.pitch + (more.pitch - low.pitch) * fits });
    },
    /** The camera's knock now: { x, z } in radians (nose down, and to the side), or null. */
    shake(reduced = false) {
      if (reduced || !strength || !(age < T.shakeSeconds)) return null;
      const a = between(T.shake, strength) * Math.PI / 180 * Math.exp(-age / T.fade) * (1 - age / T.shakeSeconds), w = age * T.hz * 2 * Math.PI;
      return { x: -a * Math.sin(w), z: a * .45 * Math.sin(w * 1.37) };
    },
    clear() { air = 0; age = Infinity; flight = null; nose = lean = 0; },
    info: () => ({ count, strength, age: age === Infinity ? null : age, nose, lean }),
  };
}
const PEAK = (() => { let top = 0; for (let t = 0; t < .5 / T.beat; t += .001) top = Math.max(top, squat(t)); return top; })();
