// When may the poster in front of the game go? (The owner, 2026-12-24: only the loading poster while the game is not ready,
// and no cars that bounce when it shows.)
//
// The game used to show at its first frame. By then a car could still be missing, a palm could still come, and every car on
// the grid dropped and rolled onto its springs in full view while the count already ran. So the picture stays until what
// stands behind it is ready to be seen, and only then fades into a game that moves without a stop:
//   - every car on the grid has a body and stands still on its springs (race/index.js gridWaits);
//   - the near city is complete: its streets, signs, trees and skyline, their pictures and programs (air-perf/ready.js);
//   - FRAMES frames in a row ran without a stop: what a program or a picture costs the first time is paid behind the picture.
// MOST_MS after it closed the picture goes in any case: nobody waits for ever for one file. The count of a race begins when
// it goes.
//
// The same rule serves the page's start and a race that puts the player in another part of the city (main.js).

export const CURTAIN = Object.freeze({
  mostMs: 12000,
  /** Frames in a row, none longer than stopMs; a computer that never gets there is not asked for more than smoothMs. */
  frames: 6, stopMs: 60, smoothMs: 1200,
});

/** One curtain for the page. `now`: the page's clock (ms). */
export function createCurtain({ now = () => performance.now(), rule = CURTAIN } = {}) {
  let phase = 'open', since = 0, runs = 0, good = 0, waits = null;
  const log = []; // [name, ms after it closed]: what it waited for, for runs and tests
  const note = (name) => { if (log.length < 60 && log.at(-1)?.[0] !== name) log.push([name, Math.round(now() - since)]); };
  return {
    /** The picture is in front of the game from now on. */
    close() { phase = 'build'; since = now(); good = 0; waits = null; log.length = 0; },
    /** No picture is in front (it never was, or the start failed). */
    drop() { phase = 'open'; },
    /**
     * Once per frame, after it was drawn. `missing`: what is not ready yet, one word, or null; `frameMs`: how long the frame
     * took. Returns true in the one frame in which the picture may go.
     */
    step(missing, frameMs) {
      if (phase === 'open') return false;
      const t = now();
      waits = t - since < rule.mostMs ? missing : null;
      if (waits) { phase = 'build'; good = 0; note(waits); return false; }
      if (phase === 'build') { phase = 'smooth'; runs = t; good = 0; note('smooth'); return false; }
      good = frameMs <= rule.stopMs ? good + 1 : 0;
      if (good < rule.frames && t - runs < rule.smoothMs) return false;
      phase = 'open';
      note('open');
      return true;
    },
    /** The picture is in front of the game. */
    get closed() { return phase !== 'open'; },
    /** Something is still being built behind it: the work may take long frames, and few pictures are drawn (air-perf/ready.js). */
    get building() { return phase === 'build'; },
    info: () => ({ phase, waits, log: log.slice() }),
  };
}
