// When may the picture in front of the game go? (Broderick, 2026-12-24: "if the game's not ready, just don't show the load
// screen. Just show the Fog City loading poster", and "the cars are bouncing around too much right now".)
//
// The game used to show at its first frame. By then a car could still be missing, a palm could still come, and every car on
// the grid dropped and rolled onto its springs in full view while the count already ran. So the picture stays until what
// stands behind it is ready to be seen, and only then fades into a game that moves without a stop:
//   needs   what must be right whatever the line and the computer: every car on the grid has a body and stands still on its
//           springs (race/index.js gridWaits), the pictures and programs of what is in view are in use
//   wants   the rest of the near city (air-perf/ready.js). A slow line does not hold the player for it longer than WANT_MS.
//   smooth  FRAMES frames in a row without a stop: what a program or a picture costs the first time is paid behind the picture
// MOST_MS after it closed the picture goes in any case. The count of a race begins when it goes.
//
// The same rule serves the page's start and a race that puts the player in another part of the city (main.js).

export const CURTAIN = Object.freeze({
  wantMs: 5000, mostMs: 12000,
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
     * Once per frame, after it was drawn. `needs`, `wants`: a short reason, or null; `frameMs`: how long the frame took.
     * Returns true in the one frame in which the picture may go.
     */
    step({ needs = null, wants = null, frameMs = 0 } = {}) {
      if (phase === 'open') return false;
      const t = now(), held = t - since;
      waits = needs ?? (held < rule.wantMs ? wants : null);
      if (waits && held < rule.mostMs) { phase = 'build'; good = 0; note(waits); return false; }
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

/**
 * What step() asks for, from what the page knows. `grid`: what the race's grid waits for (race/index.js gridWaits); `ready`
 * and `waitingFor`: the near city (air-perf/ready.js createReadiness). A picture or a program whose file is in is the
 * computer's own work: it is waited for on any line.
 */
export function waitsOf({ grid = null, ready = false, waitingFor = null, frameMs = 0 } = {}) {
  const own = waitingFor === 'textures' || waitingFor === 'shaders' ? waitingFor : null;
  return { needs: grid ?? own, wants: ready ? null : waitingFor ?? 'quiet', frameMs };
}
