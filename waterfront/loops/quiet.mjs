// The loops keep quiet during the ten-minute loop (waterfront/sticky: the opening race from the Ferry Building, the
// first fare to Fort Point, its results card). Owner, 2026-12-24, on that screen: "Way too much text and stuff going
// on on this screen. Remove whatever we don't need. Esp for a mobile game". While its clean screen (body class
// `loop-hud`), its results card (`sticky-run-card`) or the note of a loop that ended early (`loop-again`: the note and
// the Race button, nothing over them) is up:
//   - nothing of the loops is on the HUD: no cards, no notes, no flow chain, no rank chip (hud.js hides them);
//   - nothing new starts: no gig line, rider's request, happening, regular or lost item. Of the modules' frames only
//     those in RUNS_QUIET run: they count (streets driven) or hold (the sounds: a held cue drops in time), or only
//     animate what is hidden (the career's chip), or are asked for by the ten-minute loop itself (a mission right after
//     its race: missions/ offers and starts nothing on its own in the quiet);
//   - what the race and the fare earned is kept (XP, a rank, a gig paid), and told in one short note once the card has
//     closed (createHeldNotes).
// A player who leaves the loop (an unfinished race, free roam) leaves these classes too, and the loops start then.
//
// Any other fare or shift keeps a calm screen as well (body class `drive-hud`; the owner asked for it after a shift on
// his Mac the same day). There the loops go on: a rider still asks for something, a regular still tells a story, streets
// still count. But the HUD shows only what the rider says, while they say it (a slot child marked data-calm="now":
// hud.js), and the notes wait: once the fare or the shift and its card are over, one short note tells what was earned.
// Pure: no DOM, no clock.

/** The body classes under which the loops say nothing and start nothing. */
export const QUIET_CLASSES = Object.freeze(['loop-hud', 'sticky-run-card', 'loop-again']);
/** The modules whose frame runs in the quiet (loops/index.js MODULES ids). */
export const RUNS_QUIET = Object.freeze(['career', 'streets', 'sounds', 'missions']);
/**
 * Does this module's frame run now? In the quiet only those of RUNS_QUIET do, and each other module once more as the
 * quiet starts (`awake`: its last frame was outside the quiet): in that frame nothing is free and the HUD is held, so
 * it takes down what it offers, and a key pressed in the race never starts a run the player was offered before it.
 */
export const runsNow = (id, quiet, awake = false) => !quiet || awake || RUNS_QUIET.includes(id);
/** At most this many notes wait in the quiet; the oldest go first. */
export const MOST_HELD = 12;

/** The quiet lasts this long (s) after the classes go: "Race again" on the results card closes it a frame or two before
 * the clean screen is back, and the loops' cards come in after the card has gone, not under it. */
export const LINGER_S = 1;

/** The body classes of a calm screen: an ordinary fare or shift in the cab, and the shift's result card. */
export const CALM_CLASSES = Object.freeze(['drive-hud', 'sticky-shift-card']);

const any = (list) => (classes) => list.some((c) => Boolean(classes?.contains?.(c)));
/** Is the ten-minute loop's screen up? `classes` is a DOMTokenList (or anything with contains()). */
export const isQuiet = any(QUIET_CLASSES);
/** Is the calm screen of an ordinary fare or shift up? */
export const isCalm = any(CALM_CLASSES);

/** The quiet (or, with `is: isCalm`, the calm) over time: call it once a frame with the body's classes and the frame's
 *  time (s). */
export function createQuiet({ linger = LINGER_S, is = isQuiet } = {}) {
  let left = 0;
  return (classes, dt = 0) => {
    left = is(classes) ? linger : Math.max(0, left - Math.max(0, dt));
    return left > 0;
  };
}

/**
 * The notes made in the quiet or the calm: add(note) keeps one, take() gives them back as one note: the most important
 * one (the newest of those: a loop can earn two ranks, and the last is where the driver stands), with one line that says
 * how many more there are in place of its own. Two kinds are no news by then and are dropped: a routine one (priority 0),
 * and one that is only good at its moment (`moment: true`: "Over 15 mph", a missed clock).
 */
export function createHeldNotes() {
  let held = [];
  return {
    add(note) {
      if (!note?.title || note.moment || (note.priority ?? 1) <= 0) return null;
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
