// How many programs may be drawn for the first time in a frame (air-perf, 2026-12-24).
//
// On a Mac the graphics process builds the chip's own version of a program at its first draw, one after the other, and
// keeps it on disk. On a player's first visit nothing is stored: a frame with many new programs then holds that process
// for seconds, and the page stops at its next question to it (Mac M5 Max, 60 s ride: stops of 3 to 4 s, some 20 frames
// over 100 ms; none once the programs were stored). Linking is over by then, so the shader gate did not see it.
//
// Here a marker (a fence) goes behind each frame's commands. The time until it is passed says how far behind the
// graphics process is. New programs that cost nothing double the number a frame may bring; slow ones cut it, down to one,
// and while the process is behind no new one goes out and nothing is asked. The page keeps moving, and what is new comes in
// a little later.

/** Markers older than this mean that the graphics process is behind. */
export const BEHIND_MS = 40;
/** What a frame's new programs may cost over a frame without any: in a drive, in the menu, and while the menu waits for
 *  the city (its picture is drawn four times a second then: main.js SETTLE_DRAW_MS). */
export const COST_MS = 24, MENU_COST_MS = 60, SETTLE_COST_MS = 200;
export const FIRST_ALLOWANCE = 4, MOST = 256;
/** When something has been held back in every frame for this long, a frame brings at least AT_LEAST, whatever they cost:
 *  a slow graphics chip is always behind, and its city must fill all the same. */
export const PATIENCE_MS = 5000, AT_LEAST = 4;
/** From this allowance on new programs are known to be cheap here (they are stored): nothing has to wait for them. */
const CHEAP = 16;

/** The rule without a graphics context (tests drive it). fence() returns a marker, passed(marker) whether it is behind us. */
export function createFirstDrawPace({ fence, passed, drop = () => {}, now = () => performance.now(), costMs = () => COST_MS }) {
  const marks = []; // { mark, at, firsts, links, looks: how often it was not passed yet }
  const stats = { on: true, firsts: 0, held: 0, allowance: FIRST_ALLOWANCE, usual: 0, longest: 0 };
  let here = 0, usual = null, allowance = FIRST_ALLOWANCE, looked = false, heldSince = null, heldHere = false;
  /** Once a frame: which markers are passed, and what the new programs behind them cost. */
  function look() {
    if (looked) return;
    looked = true;
    while (marks.length && passed(marks[0].mark)) {
      const { mark, at, firsts, looks } = marks.shift();
      drop(mark);
      const lag = now() - at;
      if (firsts === 0) usual = usual === null ? Math.min(lag, BEHIND_MS) : usual + (Math.min(lag, usual * 2 + 1) - usual) * (lag < usual ? 0.3 : 0.05); // (one long stop is not the usual)
      else {
        // (passed by the very next frame: no cost that anyone can see, however long that frame was)
        const cost = looks === 0 ? 0 : lag - (usual ?? 0);
        stats.longest = Math.max(stats.longest, Math.round(cost));
        // (as many as fit into COST_MS at this price; when they were cheap, twice as many as went out)
        const most = Math.max(costMs(), (usual ?? 0) / 2);
        allowance = cost <= most ? Math.min(MOST, Math.max(allowance, firsts * 2)) : Math.max(1, Math.min(allowance, Math.floor(firsts * most / cost)));
      }
      stats.allowance = allowance; stats.usual = Math.round(usual ?? 0);
    }
    for (const m of marks) m.looks++;
  }
  // (only new programs count: without any on the way, a slow frame is not theirs)
  const behind = () => { look(); const m = marks.find((x) => x.firsts > 0); return m !== undefined && now() - m.at > (usual ?? 0) + BEHIND_MS; };
  const impatient = () => heldSince !== null && now() - heldSince >= PATIENCE_MS;
  return {
    stats, behind,
    /** No new program is on its way, to be linked or drawn, so a question to the graphics process is answered at once. (It answers in order: one
     *  asked behind a new program waits for it.) */
    clear() { look(); return allowance >= CHEAP ? !behind() : here === 0 && !marks.some((x) => x.firsts > 0 || x.links); },
    /** Something has waited in every frame for a long time: then it goes, whatever it costs. */
    impatient,
    /** Something was held back for another reason than this count. */
    hold() { stats.held++; heldHere = true; },
    /** A new program went out without asking. */
    note() { here++; stats.firsts++; },
    /** May a program that no draw has used go out now? Counts it when it may. */
    may() {
      if (impatient() ? here >= Math.max(allowance, AT_LEAST) : behind() || here >= allowance) { stats.held++; heldHere = true; return false; }
      here++; stats.firsts++;
      return true;
    },
    /** Once a frame, after its draws. links: programs were sent off to be linked in it. */
    frame(links = false) {
      look();
      if (marks.length < 8) marks.push({ mark: fence(), at: now(), firsts: here, links, looks: 0 });
      else { marks[7].firsts += here; marks[7].links ||= links; }
      if (!heldHere) heldSince = null; else heldSince ??= now();
      here = 0; looked = heldHere = false;
    },
  };
}

/** On a real context. Off in Safari's engine, where asking for a marker stops the page as well; ?firstPace=1 or 0 decides. */
export function installFirstDrawPace(gl, { safari = false, flag = null, costMs } = {}) {
  if (flag === '0' || (safari && flag !== '1') || typeof gl?.fenceSync !== 'function') return null;
  return createFirstDrawPace({
    costMs,
    fence: () => { const s = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0); gl.flush(); return s; },
    passed: (s) => !s || gl.isContextLost() || gl.getSyncParameter(s, gl.SYNC_STATUS) === gl.SIGNALED,
    drop: (s) => { if (s) gl.deleteSync(s); },
  });
}
