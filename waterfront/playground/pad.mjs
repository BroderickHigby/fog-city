// The controller's buttons on what the Playground has on the screen. Pure: main.js's menu pad hands the new presses of A, B and
// X here first, and latches the buttons, so that a press is not the game's own too. An offer in the street takes X, the button
// that also takes a rider: A is a driving button (issue 518). X held down ends a run (loops/hold.mjs). On a result A plays again
// and B closes, as on every card.

/**
 * What a press does in `phase`: 'start' (X on the line at a challenge's marker, A for Retry on a result), 'leave' (X in a run: held
 * down it ends the run), 'close' (B or X on a result), or null: the press is the game's own.
 */
export function cardPadAction(phase, { a = false, b = false, x = false } = {}) {
  if (phase === 'intro') return x ? 'start' : null;
  if (phase === 'count' || phase === 'run') return x ? 'leave' : null;
  if (phase === 'result') return a ? 'start' : b || x ? 'close' : null;
  return null;
}

/**
 * Is a press of X meant for the line at the marker? `seen`: it is on the screen. `unread`: a mission's line has just taken its place, and
 * nobody can have read that one yet: the press still means what it meant a moment ago (issues 810 and 904; it was lost, for a mission
 * does not take it so early).
 */
export const meantForMarker = ({ seen, unread = false }) => Boolean(seen || unread);
