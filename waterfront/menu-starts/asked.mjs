// Does the visitor want the game yet?
//
// A page that asks for the city as it opens (an app, an invitation, a link with a start of its own): from the first moment. A web visit that
// stops at "Play Online" (./online.js): from the press on. Until then the first page may have begun the game (../load-time/early-game.mjs).
// Nobody sees it or hears it, it answers no key, and what went wrong is said at the press.

/** One for the page (below); the tests make their own. */
export function createAsked() {
  let asked = true, waiting = [];
  return {
    isAsked: () => asked,
    /** run(), once the visitor wants the game: now, if that is so already, else right after the press. */
    whenAsked(run) { if (asked) run(); else waiting.push(run); },
    /** The page offers the game first. */
    offerGame() { asked = false; },
    /** The press. (What waited runs when the press is through, one after the other: one that fails does not stop the next.) */
    askForGame() {
      if (asked) return;
      asked = true;
      for (const run of waiting) Promise.resolve().then(run);
      waiting = [];
    },
    /** The game's keys (page-wide listeners that come after this one) are silent until the press. Those of the first page itself come before it. */
    holdKeys(page = window) {
      const hold = (e) => { if (!asked) e.stopImmediatePropagation(); };
      for (const name of ['keydown', 'keyup']) page.addEventListener(name, hold);
    },
  };
}
export const { isAsked, whenAsked, offerGame, askForGame, holdKeys } = createAsked();
