// After the finish the next race begins by itself, or at once with a tap on its button. A tap beside it stops that, and nobody is
// ever caught in a row of races: after one without a touch it waits too. Pure: no DOM, no clock.
export const NEXT = Object.freeze({
  seconds: 8, // until it begins
  deaf: .8,   // s: a thumb that was still on Gas does not press anything
});

export function createNext(N = NEXT) {
  let since = Infinity, runs = false;
  return {
    /** The finish. `alone`: nobody touched anything in that race. */
    begin({ alone = false } = {}) { since = 0; runs = !alone; },
    /** From now on it waits for the button. */
    stay() { runs = false; },
    /** Once a tick while the result shows. True: now the next race begins. */
    step(dt) { since += dt; if (!runs || since < N.seconds) return false; runs = false; return true; },
    /** How much of the wait is over, 0 to 1. (0: it waits for a tap) */
    get part() { return runs ? Math.min(1, since / N.seconds) : 0; },
    /** Taps count. */
    get open() { return since >= N.deaf; },
  };
}
