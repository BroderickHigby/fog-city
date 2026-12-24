// The loops keep quiet during the ten-minute loop (waterfront/sticky: the opening race from the Ferry Building, the
// first fare to Fort Point, its results card). Owner, 2026-12-24, on that screen: "Way too much text and stuff going
// on on this screen. Remove whatever we don't need. Esp for a mobile game". While its clean screen (body class
// `loop-hud`) or its results card (`sticky-run-card`) is up:
//   - nothing of the loops is on the HUD: no cards, no notes, no flow chain, no rank chip (hud.js hides them);
//   - nothing new starts: no gig line, rider's request, happening, regular or lost item. Of the modules' frames only
//     those in RUNS_QUIET run: they count (streets driven) or hold (the sounds: a held cue drops in time), or only
//     animate what is hidden (the career's chip);
//   - what the race and the fare earned is kept (XP, a rank, a gig paid), and told in one short note once the card has
//     closed (createHeldNotes).
// A player who leaves the loop (an unfinished race, free roam) leaves these classes too, and the loops start then.
// Pure: no DOM, no clock.

/** The body classes under which the loops say nothing and start nothing. */
export const QUIET_CLASSES = Object.freeze(['loop-hud', 'sticky-run-card']);
/** The modules whose frame runs in the quiet (loops/index.js MODULES ids). */
export const RUNS_QUIET = Object.freeze(['career', 'streets', 'sounds']);
/** At most this many notes wait in the quiet; the oldest go first. */
export const MOST_HELD = 12;

/** The quiet lasts this long (s) after the classes go: "Race again" on the results card closes it a frame or two before
 * the clean screen is back, and the loops' cards come in after the card has gone, not under it. */
export const LINGER_S = 1;

/** Is the ten-minute loop's screen up? `classes` is a DOMTokenList (or anything with contains()). */
export const isQuiet = (classes) => QUIET_CLASSES.some((c) => Boolean(classes?.contains?.(c)));

/** The quiet over time: call it once a frame with the body's classes and the frame's time (s). */
export function createQuiet({ linger = LINGER_S } = {}) {
  let left = 0;
  return (classes, dt = 0) => {
    left = isQuiet(classes) ? linger : Math.max(0, left - Math.max(0, dt));
    return left > 0;
  };
}

/**
 * The notes made in the quiet: add(note) keeps one (a routine one, priority 0, is not news by then and is dropped),
 * take() gives them back as one note: the most important one (the newest of those: a loop can earn two ranks, and the
 * last is where the driver stands), with one line that says how many more there are in place of its own.
 */
export function createHeldNotes() {
  let held = [];
  return {
    add(note) {
      if (!note?.title || (note.priority ?? 1) <= 0) return null;
      held.push(note);
      if (held.length > MOST_HELD) held.shift();
      return note;
    },
    take() {
      if (!held.length) return null;
      const all = held;
      held = [];
      const top = all.reduce((a, b) => ((b.priority ?? 1) >= (a.priority ?? 1) ? b : a));
      const more = all.length - 1;
      return more ? { ...top, line: '+' + more + ' more in Career' } : top;
    },
    size: () => held.length,
  };
}
