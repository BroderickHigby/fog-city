// A pad on a playground card (owner, 2026-12-14: "A starts, B closes the card"). Pure: main.js's menu pad code
// hands the new presses of A and B here while a card is open, and latches the buttons as it does for its menu,
// so B does not also get the driver out and A does not sound the horn.

/**
 * What a press of A or B does on the card of `phase`: 'start' (the intro card's Start, the result card's
 * Retry), 'close' (Not now, Drive on), or null (no card: the press is the game's own).
 */
export function cardPadAction(phase, { a = false, b = false } = {}) {
  if (phase !== 'intro' && phase !== 'result') return null;
  if (a) return 'start';
  if (b) return 'close';
  return null;
}

/** True when a card is open that the pad's A and B act on (main.js latches the pad's buttons then). */
export const padCardOpen = (phase) => phase === 'intro' || phase === 'result';
