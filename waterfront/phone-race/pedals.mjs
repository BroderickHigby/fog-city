// The pedals under the right thumb, one joined control: Gas in the middle, Brake on its left side, Boost on top, and beside Boost
// Rocket, while one is loaded (rockets.mjs). The thumb slides from one to the other without lifting. The car drives only as long as somebody gives gas, and nobody brakes for the player.
// The brake button drifts too: on a straight it is a brake, before a corner it brakes down to the corner's speed, and with the
// wheel turned into the corner the car slides round it and shoots out with a push. "Automatic gas" in the pause brings back a car
// that drives by itself and slows down for the corners (help.mjs). Keys and a controller have pedals of their own
// (race/input.mjs). Pure: no DOM, no clock.
//
//   const got = stepPedals(state, wheel, new Set(['gas']), car.speed, DT, { corner });   // state = got.state; race.step(got.input)
import { touchDrivingInput } from '../touch-driving.mjs';

const KEY = 'fogcity.phone.gas', RAD = Math.PI / 180;
export const PEDALS = Object.freeze({
  still: .5,        // m/s: Brake held on at a standstill ...
  reverseAfter: .6, // s: ... drives back after so long,
  back: .45,        // with this share of the gas: away from a wall, not a race backward
  // The brake button before a corner (cornerAt in help.mjs): the car brakes down to the speed at which it can slide round it and
  // keeps that speed, so nobody has to find the right metre. With the wheel turned by more than `wheel` into a corner of `bend`
  // radians or more, it slides from the place on from which the slide ends on the next street (`grip`: m/s² that a slide turns
  // with; `lag`: seconds until it does), when it is not more than `over` m/s too quick, or `late` where it is now or never. When
  // the car's way is `turned` radians away from the next street, the slide ends by itself with its push, and for `out` seconds
  // the button is Gas: the finger may stay. A wheel turned too early turns the car only `early` radians off the street before that
  // place, so it does not run into the inner side of the corner. Below `slow` m/s the button is only a brake, but not for a finger
  // that came in too fast, hit the barrier within `near` m of the corner and still holds on: it drives the car round the corner.
  wheel: .45, bend: .3, grip: 20, lag: .12, fast: 13, over: 2.5, late: 10, turned: .16, out: 1, early: .14, slow: 9, near: 24,
});

/**
 * The control's shape, in radii of Gas from its middle: a ring round Gas in three parts. Degrees go from the right counter-clockwise.
 * controls.js draws it and a finger is measured with the same numbers. `phone`, `tablet`: the radius in points (style.css).
 */
export const POD = Object.freeze({
  phone: 54, tablet: 72,
  ring: Object.freeze([1.1, 2]), arcs: Object.freeze({ brake: Object.freeze([147, 208]), shift: Object.freeze([101, 141]), rocket: Object.freeze([60, 95]) }),
  edge: 1.05, keep: .1,    // for a finger Gas ends here, and it keeps the pedal it has for so much longer
  split: 144, turn: 8,     // the same between Brake and Boost, degrees
  over: 98,                // and between Boost and Rocket
  brake: 240, rocket: 40,  // Brake ends here, below Gas, and Rocket here, on its right side: from there on it is Gas again
  far: 2.6,                // farther away a finger keeps what it had
});

/** The middle of a pedal; y goes up. */
export function podMiddle(pedal) {
  const arc = POD.arcs[pedal]; if (!arc) return { x: 0, y: 0 };
  const at = (arc[0] + arc[1]) / 2 * RAD, r = (POD.ring[0] + POD.ring[1]) / 2;
  return { x: Math.cos(at) * r, y: Math.sin(at) * r };
}
/** How much of the screen it covers, in squared radii of Gas. */
export const podCovers = () => Math.PI + Object.values(POD.arcs).reduce((sum, [from, to]) => sum + (to - from) * RAD / 2 * (POD.ring[1] ** 2 - POD.ring[0] ** 2), 0);

/**
 * The pedal under a finger at (x, y). `was`: what it was on, or gets when it comes down beside the control; `middle`: the pedal in the
 * middle; `rocket`: is one loaded? Without one its place is Gas, or nothing when Boost has the middle.
 */
export function pedalAt(x, y, was = null, middle = 'gas', rocket = false) {
  const r = Math.hypot(x, y), at = (Math.atan2(y, x) / RAD + 360) % 360;
  if (r > POD.far) return was;
  if (r < POD.edge + (was === middle ? POD.keep : was ? -POD.keep : 0)) return middle;
  const split = POD.split + (was === 'brake' ? -POD.turn : was === 'shift' ? POD.turn : 0), over = POD.over + (was === 'rocket' ? POD.turn : was === 'shift' ? -POD.turn : 0);
  if (at >= POD.rocket && at < over) return rocket ? 'rocket' : middle === 'gas' ? middle : null;
  return at >= split && at < POD.brake ? 'brake' : at >= over && at < split ? 'shift' : middle;
}

const NONE = Object.freeze({ mode: null, side: 0, aim: 0, left: 0, wheel: 1, top: 0 }), DRIFTS = new Set(['drift']), GAS = new Set(['gas']), wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
export const createPedals = () => ({ steer: 0, throttle: 0, brake: 0, still: 0, rocket: false, ...NONE });

/** What the brake button does now. mode: 'slide', 'out' (after a slide), 'keep' (slow enough for the corner ahead) or null: it brakes. */
function brakeButton(state, speed, corner, dt) {
  const { mode, side, aim } = state, P = PEDALS, top = Math.max(state.top, speed), quick = top > P.fast; // (`top`: the speed at which the finger came down)
  if (mode === 'slide') return speed > P.slow && corner && wrap(aim - corner.way) * side > P.turned ? { ...NONE, top, mode, side, aim } : { ...NONE, top, mode: 'out', left: P.out };
  if (mode === 'out' && state.left > dt) return { ...NONE, top, mode, left: state.left - dt };
  if (!corner?.angle) return { ...NONE, top };
  if (speed <= P.slow) return { ...NONE, top, mode: quick && Math.abs(corner.at) < P.near ? 'keep' : null };
  const over = speed - corner.most, into = Math.sign(state.steer), here = speed * speed / P.grip * Math.tan(Math.min(1.2, Math.abs(corner.angle) / 2)) + speed * P.lag;
  if (speed > P.fast && Math.abs(state.steer) > P.wheel && into * corner.angle > P.bend && corner.at < here && over < (corner.at < 4 ? P.late : P.over)) return { ...NONE, top, mode: 'slide', side: into, aim: corner.aim };
  const wheel = corner.at > here ? Math.max(0, Math.min(1, 2 - wrap(corner.way - corner.street) * Math.sign(corner.angle) / P.early)) : 1; // (its share of the steering into the corner)
  return { ...NONE, top, side: Math.sign(corner.angle), wheel, mode: over <= 0 && (corner.end ?? corner.at) > -4 ? 'keep' : null };
}

/**
 * One tick. `wheel`: the steering that the other thumb asks for, -1 to 1; `held`: the names of the pedals under a finger; `corner`:
 * (top) => cornerAt(…, top) (help.mjs), asked for only with the brake button. Returns { input, state }.
 */
export function stepPedals(state, wheel, held, speed, dt, { auto = false, corner = null } = {}) {
  const braking = held.has('brake'), button = braking ? brakeButton(state, speed, corner?.(Math.max(state.top, speed)) ?? null, dt) : NONE, { mode } = button;
  const { steer, throttle, brake, drift, boost } = touchDrivingInput(state, wheel * button.side > 0 ? wheel * button.wheel : wheel, mode === 'slide' ? DRIFTS : mode ? GAS : held, speed, dt, true, true);
  const rocket = held.has('rocket'), input = { steer, throttle, brake, drift, boost, rocket: rocket && !state.rocket }; // (one press, one shot)
  let still = 0;
  if (!auto && !mode) {
    if (braking && (Math.abs(speed) < PEDALS.still || state.still >= PEDALS.reverseAfter)) still = state.still + dt;
    if (still >= PEDALS.reverseAfter) Object.assign(input, { throttle: -PEDALS.back, brake: 0 });
    else if (!held.has('gas') && !held.has('shift') && !rocket) input.throttle = 0; // (Boost and Rocket keep the gas on)
  }
  return { input, state: { steer, throttle: input.throttle, brake: input.brake, still, rocket, ...button } };
}

/** Who gives gas: the player, or the car (`auto`). It stays on the device. */
export function createGas(storage = null) {
  let auto = false;
  try { auto = storage?.getItem(KEY) === 'auto'; } catch { /* storage is optional */ }
  return {
    get auto() { return auto; },
    set auto(on) { auto = Boolean(on); try { storage?.setItem(KEY, auto ? 'auto' : 'own'); } catch { /* storage is optional */ } },
  };
}
