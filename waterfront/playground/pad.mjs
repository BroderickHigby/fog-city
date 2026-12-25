// The controller's buttons on what the Playground has on the screen (owner, 2026-12-14: "A starts, B closes the card"). Pure:
// main.js's menu pad hands the new presses of A, B and X here first, and latches the buttons, so that A does not honk, B does
// not get the driver out and X books no rider.

/**
 * What a press does in `phase`: 'start' (A on the line at a challenge's marker, and Retry on a result), 'leave' (X ends a run,
 * and so does a mission's, issue 491), 'close' (B or X on a result), or null: the press is the game's own.
 */
export function cardPadAction(phase, { a = false, b = false, x = false } = {}) {
  if (phase === 'intro') return a ? 'start' : null;
  if (phase === 'count' || phase === 'run') return x ? 'leave' : null;
  if (phase === 'result') return a ? 'start' : b || x ? 'close' : null;
  return null;
}
