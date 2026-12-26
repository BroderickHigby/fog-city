// On the controller X held down for a moment ends what is on: a mission, a challenge, a delivery, a mixer, a look through a viewer.
// One press of X is a habit there (it takes a rider, and reloads a gun: issue 518), so it must not end a game. On a keyboard one
// press of X ends it, and a tap or a click on the × does (issue 491: one key ends everything). Pure; hold-stop.js draws it.

/** `s`: how long X is held. `readS`: how long the line stays after a press that was too short. `button`: X on a standard pad. */
export const HOLD = Object.freeze({ s: 0.7, readS: 1.6, button: 2 });

export function createHold({ s = HOLD.s, readS = HOLD.readS } = {}) {
  let held = -1, left = 0;
  return {
    /** X went down. */
    press() { held = 0; left = readS; },
    /** What was on is over. */
    drop() { held = -1; left = 0; },
    /** One frame of `dt` seconds. `down`: is X still down? True in the one frame in which it was held long enough. */
    step(dt, down) {
      if (held < 0) { left = Math.max(0, left - dt); return false; }
      if (!down) { held = -1; return false; }
      held += dt;
      if (held < s) return false;
      held = -1; left = 0;
      return true;
    },
    /** Is the line on the screen? */
    up: () => held >= 0 || left > 0,
    /** How much of its bar is full: 0 to 1. */
    part: () => (held < 0 ? 0 : Math.min(1, held / s)),
  };
}
