// The gamepad's part: a short pulse for a bank, a rank-up and a relic found. Pure: the pulses and the rule
// for "the player drives with the pad now"; pad.js finds the pad and plays them.
//
// The pad is the player's when it moved last: its stick past the dead zone or a trigger or button pressed
// (main.js's own rule for gamepad driving), more recently than a key or a touch, within RECENT_MS.
// A pulse is never stronger than a light curb strike (gamepad-feedback.mjs at a 0.3 strike: 50 ms, 0.09 and
// 0.24): the road's own feel stays the strongest thing in the hands.

/** How long a pad stays "in use" after its last input (ms). */
export const RECENT_MS = 10_000;

const pulse = (at, ms, strong, weak) => Object.freeze({ at, ms, strong, weak });
/** The pulses: at (s after the moment), ms (how long), strong and weak (the two motors, 0 to 1). */
export const PULSES = Object.freeze({
  // (a light buzz on the fast motor: the tips land)
  bank: Object.freeze([pulse(0, 40, 0.04, 0.18)]),
  // (more of the slow motor: the thunk of a relic in the trunk)
  find: Object.freeze([pulse(0, 50, 0.09, 0.14)]),
  // (two beats, the second fuller: the fanfare's stabs and its chord)
  rank: Object.freeze([pulse(0, 40, 0.05, 0.2), pulse(0.15, 50, 0.09, 0.24)]),
});

/** Did the pad move this sample: the stick past its dead zone, or a trigger or button down? (main.js reads the same.) */
export function padActive(pad) {
  if (!pad || pad.connected === false) return false;
  const axes = pad.axes ?? [];
  if (Math.abs(axes[0] ?? 0) > 0.1 || Math.abs(axes[1] ?? 0) > 0.14) return true;
  const buttons = pad.buttons ?? [];
  for (let i = 0; i < buttons.length; i++) {
    const b = buttons[i];
    if (b && (b.pressed || (b.value ?? 0) > 0.05)) return true;
  }
  return false;
}

/** Who drives: the pad, if it moved last and lately. `now` in ms. */
export function createPadWatch({ recent = RECENT_MS } = {}) {
  let padAt = -Infinity, otherAt = -Infinity;
  return {
    /** The pad moved (padActive). */
    pad(now) { padAt = now; },
    /** A key or a touch: the player put the pad down. */
    other(now) { otherAt = now; },
    driving: (now) => padAt > otherAt && now - padAt <= recent,
    info: (now) => ({ sincePad: Number.isFinite(padAt) ? Math.round(now - padAt) : null, sinceOther: Number.isFinite(otherAt) ? Math.round(now - otherAt) : null }),
  };
}
