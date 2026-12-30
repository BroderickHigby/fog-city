// When may the poster in front of the game go? (The owner, 2026-12-24: only the loading poster while the game is not ready,
// and no cars that bounce when it shows.)
//
// The game used to show at its first frame. By then a car could still be missing, a palm could still come, and every car on
// the grid dropped and rolled onto its springs in full view while the count already ran. So the picture stays until what
// stands behind it is ready to be seen, and only then fades into a game that moves without a stop:
//   - every car on the grid has a body and stands still on its springs (race/index.js gridWaits);
//   - the near city is complete: its streets, signs, trees and skyline, their pictures and programs (air-perf/ready.js);
//   - nothing that stands in the view is left out of the picture, the landmarks above all: on a first visit the browser still
//     makes the programs of the Ferry Building's walls when all of its files are here (air-perf/look-around.js createLeftOut);
//   - FRAMES frames in a row ran without a stop: what a program or a picture costs the first time is paid behind the picture;
//   - the game has been drawn since the last of all that came. On a slow graphics chip few frames draw behind the picture
//     (air-perf/picture-line.mjs), and the street would show without the cars that came after the last one.
//   - what the start shows stands there in its full model, not in the light one that came first, where the line brings the full
//     ones quickly (load-time/near-first.mjs waitsFull).
// What stands along the way of the first half minute is made ready right after it, while the race counts (air-perf/first-stretch.mjs).
// Nobody waits for ever for one file: from mostMs on the picture goes as soon as nothing new has come for stillMs, and at
// lastMs in any case. (It was 12 s for all but the view until 2026-12-25. On a first visit near streets were still arriving
// then, and the owner wants to see no unfinished city: on a slow line the picture stays as long as the line brings something.)
// The count of a race begins when it goes.
//
// While the start menu stands in front (the city loads behind it: online.js) nobody waits, and the picture stays until the city is
// complete, however long that takes. From the press on the limits count.
//
// The same rule serves the page's start and a race that puts the player in another part of the city (main.js).

export const CURTAIN = Object.freeze({
  /** A first visit needs most of it: the browser makes every graphics program, and the line brings the files of the street. */
  mostMs: 40000, stillMs: 8000, lastMs: 90000,
  /** Frames in a row, none longer than stopMs; a computer that never gets there is not asked for more than smoothMs in all. */
  frames: 6, stopMs: 60, smoothMs: 1200,
  /** So long without one picture: the tab was behind another one, or the computer slept. Nothing was built then, and the time does not count. */
  awayMs: 20000,
});

/** `missing` when nothing is missing, and the city only waits a moment to see whether something else comes (air-perf/ready.js
 *  QUIET_MS). There is nothing to build in that moment, so its pictures are drawn one after the other and count as smooth frames. */
export const QUIET = 'quiet';

/** Does the start menu say that the streets near the start are loading? With the photo gone the game is ready to be looked at, and what
 *  still comes goes on without words: only a start that waits for it (`choice`) says so. `ready`: the city round the player is complete. */
export const saysLoading = ({ choice, ready, shown }) => choice !== null || !(ready || shown);

/** Start race is pressed after the menu's first picture (early-race.mjs): does the loading photo come back? The city behind the menu is still
 *  being built then, for 5 to 15 s, and nobody shall race through it. `waits`: what it waits for (air-perf/ready.js waitingFor); null: it is
 *  complete, and only the moment runs in which something else could come. */
export const photoForStart = ({ ready, waits }) => !ready && waits !== null;

/** One curtain for the page. `now`: the page's clock (ms). `waited`: does somebody wait for the game yet? (asked.mjs) */
export function createCurtain({ now = () => performance.now(), rule = CURTAIN, waited = () => true } = {}) {
  let phase = 'open', since = 0, from = 0, spent = 0, good = 0, waits = null; // (from: somebody waits since then. spent: ms of waiting for smooth frames)
  let came = null, cameAt = 0, last = 0; // (what had arrived, and when the last of it did; the last frame)
  let whole = false, stood = false; // (whole: everything was there at the last frame. stood: the game was drawn since then)
  const log = []; // [name, ms after it closed]: what it waited for, for runs and tests
  const note = (name) => { if (log.length < 60 && log.at(-1)?.[0] !== name) log.push([name, Math.round(now() - since)]); };
  return {
    /** The picture is in front of the game from now on. */
    close() { phase = 'build'; since = from = cameAt = last = now(); came = null; spent = good = 0; waits = null; whole = stood = false; log.length = 0; },
    /** No picture is in front (it never was, or the start failed). */
    drop() { phase = 'open'; },
    /**
     * Once per frame, after it was drawn. `missing`: what is not ready yet, one word, or null, or QUIET; `frameMs`: how long the
     * frame took; `lacks`: what the view lacks, one word, or null; `arrived`: how much is here, a number that grows with every file,
     * shape, picture and program; `drawn`: this frame drew the game. Returns true in the one frame in which the picture may go.
     */
    step(missing, frameMs, lacks = null, arrived = null, drawn = true) {
      if (phase === 'open') return false;
      const t = now(), away = t - last > (rule.awayMs ?? Infinity) ? t - last : 0;
      since += away; from += away; cameAt += away; last = t;
      const wanted = waited();
      if (!wanted) from = t;
      if (arrived !== null && arrived !== came) { came = arrived; cameAt = t; }
      const comes = arrived !== null && t - cameAt < (rule.stillMs ?? 0) && t - from < (rule.lastMs ?? 0);
      const late = wanted && t - since >= rule.mostMs && !comes, misses = !late && missing && missing !== QUIET, lacking = late ? null : misses ? missing : lacks;
      stood = !misses && (stood || (whole && drawn));
      whole = !misses;
      waits = lacking ?? (late ? null : missing);
      if (lacking) { phase = 'build'; good = 0; note(lacking); return false; }
      if (phase === 'build') { phase = 'smooth'; good = 0; note(waits ?? 'smooth'); return false; }
      good = frameMs <= rule.stopMs ? good + 1 : 0;
      spent += frameMs;
      if (waits) return false; // (QUIET: its frames count)
      note('smooth');
      if (!(stood || late) || (good < rule.frames && spent < rule.smoothMs)) return false;
      phase = 'open';
      note('open');
      return true;
    },
    /** The game's canvas has got another size (a phone was turned): it is empty until the next picture, whatever was drawn before. */
    emptied() { stood = false; },
    /** The picture is in front of the game. */
    get closed() { return phase !== 'open'; },
    /** Something is still being built behind it: the work may take long frames, and few pictures are drawn (air-perf/ready.js). */
    get building() { return phase === 'build'; },
    /** What it waits for, one word, or null. */
    get waits() { return waits; },
    info: () => ({ phase, waits, log: log.slice() }),
  };
}
