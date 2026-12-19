// Race menus on the gamepad (owner rule for cards, 2026-12-14: A starts, B closes). The course list:
// the d-pad up and down move a highlight over the rows; View, T or Enter starts the highlighted row
// (it starts on row 1, so keyboard play does not change). The result card: B does what "Back to
// the shift" does; A stays the Rematch horn. In driving the d-pad does nothing, and B is the door
// (useKey), so the list and the card take the press first.

/** Standard gamepad buttons the race menus read. */
export const MENU_PAD = Object.freeze({ up: 12, down: 13, back: 1 });

/** Rising edges of `buttons` on `pad`. was: Map of button -> held. Returns { [button]: edge }. */
export function padEdges(was, pad, buttons) {
  const out = {};
  for (const i of buttons) {
    const on = Boolean(pad?.buttons?.[i]?.pressed);
    out[i] = on && !was.get(i);
    was.set(i, on);
  }
  return out;
}

/** The highlighted row after one d-pad step (-1 up, +1 down), kept on the list (no wrap). */
export function moveHighlight(i, n, step) {
  if (!(n > 0)) return 0;
  return Math.max(0, Math.min(n - 1, (Number.isInteger(i) ? i : 0) + Math.sign(step)));
}

/** B closes the race card only on the result card that has its buttons (not the opening run). */
export const padBackCloses = (phase, openingRun = false) => phase === 'result' && !openingRun;
