// Race Dax: the race key map (race plan 2.4), used while the race tune drives the car.
// Keyboard: W and Up are gas; S and Down brake, with a
// 12/s pedal ramp, and reverse once held 0.3 s at a standstill; A D and the arrows steer with
// the race wind and unwind rates; Space is the drift button (hold to drift, M3: it never brakes);
// a fresh press of Shift fires a boost burst from the meter, on full gas while it lasts (`firing`); with an empty meter
// Shift does nothing (owner, 2026-12-24: "if I press shift and I don't have any [NOS], it still goes").
// Gamepad: RT gas, LT brake on its own channel (and reverse after 0.3 s at a standstill), B or RB the
// drift button, A or LB boost (pad-buttons.mjs), the left stick steers (inner deadzone 0.1, outer 0.95, response 1.5).
import { keyboardSteering } from '../keyboard-steering.mjs';
import { padBoost, padDrift, padDriftBrake } from '../pad-buttons.mjs';
import { RACE_KEYS } from './tune.mjs';

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const approach = (v, target, step) => v + clamp(target - v, -step, step);

/** The stick after the race filter: inner deadzone 0.1, outer 0.95, response exponent 1.5. */
export function raceStick(axis) {
  const a = Math.abs(axis);
  if (a <= .1) return 0;
  const t = clamp((a - .1) / (.95 - .1), 0, 1);
  return Math.sign(axis) * t * Math.sqrt(t);
}
/** A trigger after the race filter: deadzone 0.05. */
const trigger = (value) => (value > .05 ? (value - .05) / .95 : 0);

export function createRaceKeysState() {
  return { steer: 0, gas: 0, brake: 0, still: 0, reversing: false };
}

/**
 * One tick of the race key map. `held`: { left, right, gas, brake, handbrake (Space: the drift
 * button), boost (Shift), firing (a burst runs), quiet (a card has the pad's A and B: they do nothing here) } (keyboard keys), `pad`: a Gamepad or null, `speed`: the car's forward
 * speed, `dt` seconds. Returns { input: { throttle, steer, brake, kickdown: false, handbrake: false,
 * drift, boost, actions: 0 }, state }. `drift` and `boost` are button states (held this tick):
 * waterfront/race/drift.mjs and boost.mjs turn them into a drift and a burst.
 */
export function raceKeys(state, held, pad, speed, dt) {
  const turn = Number(Boolean(held.right)) - Number(Boolean(held.left));
  const steerKeys = keyboardSteering(state.steer, turn, speed, dt, RACE_KEYS);
  const eased = steerKeys * (.62 + .38 * Math.abs(steerKeys));
  const stick = raceStick(pad?.axes?.[0] ?? 0);
  const rt = trigger(pad?.buttons?.[7]?.value ?? 0), lt = trigger(pad?.buttons?.[6]?.value ?? 0);
  const quiet = Boolean(held.quiet);
  const drift = Boolean(held.handbrake) || padDrift(pad, { quiet }) > .5;
  const boost = Boolean(held.boost) || padBoost(pad, { quiet, race: true });
  const brakeWant = held.brake ? 1 : lt;
  // Reverse: the brake held for 0.3 s at a standstill; it stays reverse until the brake lets go.
  const still = brakeWant > 0 && Math.abs(speed) < RACE_KEYS.standstill ? state.still + dt : 0;
  const reversing = brakeWant > 0 && (state.reversing || still >= RACE_KEYS.reverseAfter);
  const gasWant = reversing ? 0 : held.gas || held.firing ? 1 : rt;
  // (LT wins over RT)
  const gas = brakeWant > 0 && !reversing ? 0 : held.gas ? approach(state.gas, gasWant, RACE_KEYS.throttleRamp * dt) : gasWant;
  // (B brakes too while it drifts, off the gas: pad-buttons.mjs padDriftBrake. Never a reverse: it is not brakeWant)
  const bBrake = padDriftBrake(pad, { quiet, gas, speed });
  const brake = reversing ? 0 : Math.max(held.brake ? approach(state.brake, 1, RACE_KEYS.brakeRamp * dt) : lt, bBrake);
  const throttle = reversing ? -(held.brake ? 1 : lt) : gas;
  const input = {
    throttle, steer: stick || eased, brake, kickdown: false, handbrake: false, drift, boost, actions: 0,
  };
  return { input, state: { steer: steerKeys, gas: held.gas ? gas : 0, brake: held.brake ? brake : 0, still, reversing } };
}
