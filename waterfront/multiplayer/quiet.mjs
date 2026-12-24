// Live multiplayer: the notes of the room while the ten-minute loop keeps its clean screen (the body class
// `loop-hud`, waterfront/sticky) or shows its results card. A note that still means something later (who
// joined, a new name) waits; a passing one (a honk, a preset message) is dropped. Pure: no DOM or clock.

/** At most this many notes wait; the oldest go first. */
export const MOST_HELD = 3;
/** The body classes under which the room stays quiet. */
export const QUIET = Object.freeze(['loop-hud', 'sticky-run-card']);

/** isQuiet(): the clean screen is on; show(text): put a note on the screen. */
export function createNotes({ isQuiet, show }) {
  let held = [];
  return {
    add(text, { passing = false } = {}) {
      if (!isQuiet()) { show(text); return; }
      if (!passing) held = [...held, text].slice(-MOST_HELD);
    },
    /** Shows what waited, once the screen is free. Returns whether nothing waits any more. */
    flush() {
      if (held.length && !isQuiet()) { for (const text of held.splice(0)) show(text); }
      return !held.length;
    },
  };
}
