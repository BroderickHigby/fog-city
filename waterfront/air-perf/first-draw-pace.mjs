// How many programs may be drawn for the first time in a frame (air-perf, 2026-12-24).
//
// On a Mac the graphics process builds the chip's own version of a program at its first draw, one after the other, and
// keeps it on disk. On a player's first visit nothing is stored: a frame with many new programs then holds that process
// for seconds, and the page stops at its next question to it (Mac M5 Max, 60 s ride: stops of 3 to 4 s, some 20 frames
// over 100 ms; none once the programs were stored). Linking is over by then, so the shader gate did not see it.
//
// Here a marker (a fence) goes behind each frame's commands. The time until it is passed says how far behind the
// graphics process is. New programs that cost nothing let a frame bring more of them; dear ones cut the number, down to one,
// and while the process is behind no new one goes out and nothing is asked. The page keeps moving, and what is new comes in
// a little later.

/** Markers older than this mean that the graphics process is behind. */
export const BEHIND_MS = 40;
/** What a frame's new programs may cost over a frame without any: in a drive, in the menu, and while the menu waits for
 *  the city (its picture is drawn four times a second then: main.js SETTLE_DRAW_MS). */
export const COST_MS = 24, MENU_COST_MS = 60, SETTLE_COST_MS = 200;
/** The price of a new program in ms: the first guess, and under which nothing has to wait for one (they are stored). */
export const FIRST_PRICE = 6, CHEAP_PRICE = 1.5;
export const MOST = 256;
/** A frame's new programs once cost this much: nothing is stored here. */
const SEEN_DEAR_MS = 100;
/** When something has been held back in every frame for this long, and fewer than A_SECOND went out a second, a frame
 *  brings at least AT_LEAST, whatever they cost: a slow graphics chip is always behind, and its city must fill all the
 *  same. (Without the second rule a fast Mac on a first visit stopped for 2.4 s, five seconds after the click.) */
export const PATIENCE_MS = 5000, A_SECOND = 4, AT_LEAST = 4;

/** Are the chip's programs stored from an earlier visit? The time until a marker is passed cannot tell: it is seen once a
 *  frame, so one new program alone looks as if it cost 16 ms, and a repeat visit waited 3 s for nothing (Mac). The page's own
 *  questions about a program's uniforms can: they wait for all programs before them. note(ms) takes the time of each;
 *  stored() is true after STORED_READS quick ones, and never again once STORED_READS in a row took DEAR_MS together. */
export const STORED_READS = 20, DEAR_MS = 150;
export function createStoredWatch() {
  const last = [];
  let sum = 0, dear = false;
  return {
    note(ms) {
      last.push(ms); sum += ms;
      if (last.length > STORED_READS) sum -= last.shift();
      if (sum >= DEAR_MS) dear = true;
    },
    stored: () => !dear && last.length >= STORED_READS,
  };
}

/** The rule without a graphics context (tests drive it). fence() returns a marker, passed(marker) whether it is behind us. */
export function createFirstDrawPace({ fence, passed, drop = () => {}, now = () => performance.now(), costMs = () => COST_MS, stored = () => false }) {
  const marks = []; // { mark, at, firsts, links, looks: how often it was not passed yet }
  const stats = { on: true, firsts: 0, held: 0, allowance: 0, price: FIRST_PRICE, usual: 0, longest: 0 };
  let over = 0, overLinks = false; // (went out while eight markers were on the way: they belong to the next marker, never to an earlier one)
  let here = 0, usual = null, price = FIRST_PRICE, looked = false, heldSince = null, firstsThen = 0, heldHere = false;
  /** As many as fit into a frame's cost at this price. */
  const allowance = () => stored() ? MOST : Math.max(1, Math.min(MOST, Math.floor(Math.max(costMs(), (usual ?? 0) / 2) / Math.max(price, 0.01))));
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
        // (a dear one counts at once; cheap ones bring the price down step by step, slowly where dear ones were seen: some
        // programs are small, and many of the others behind them would stop the page)
        const p = cost / firsts;
        price = p > price ? p : price + (p - price) * (stats.longest > SEEN_DEAR_MS ? 0.15 : 0.5);
      }
      stats.price = Math.round(price * 10) / 10; stats.allowance = allowance(); stats.usual = Math.round(usual ?? 0);
    }
    for (const m of marks) m.looks++;
  }
  // (only new programs count: without any on the way, a slow frame is not theirs)
  const behind = () => { look(); const m = marks.find((x) => x.firsts > 0); return m !== undefined && now() - m.at > (usual ?? 0) + BEHIND_MS; };
  const impatient = () => {
    const ms = heldSince === null ? 0 : now() - heldSince;
    return ms >= PATIENCE_MS && (stats.firsts - firstsThen) * 1000 / ms < A_SECOND;
  };
  return {
    stats, behind,
    /** No new program is on its way, to be linked or drawn, so a question to the graphics process is answered at once. (It answers in order: one
     *  asked behind a new program waits for it.) */
    clear() { look(); return price < CHEAP_PRICE || stored() ? !behind() : here === 0 && over === 0 && !overLinks && !marks.some((x) => x.firsts > 0 || x.links); },
    /** Something has waited in every frame for a long time: then it goes, whatever it costs. */
    impatient,
    /** Something was held back for another reason than this count. */
    hold() { stats.held++; heldHere = true; },
    /** A new program went out without asking. */
    note() { here++; stats.firsts++; },
    /** May a program that no draw has used go out now? Counts it when it may. */
    may() {
      if (impatient() ? here >= Math.max(allowance(), AT_LEAST) : behind() || here >= allowance()) { stats.held++; heldHere = true; return false; }
      here++; stats.firsts++;
      return true;
    },
    /** Once a frame, after its draws. links: programs were sent off to be linked in it. */
    frame(links = false) {
      look();
      over += here; overLinks ||= links;
      if (marks.length < 8) { marks.push({ mark: fence(), at: now(), firsts: over, links: overLinks, looks: 0 }); over = 0; overLinks = false; }
      if (!heldHere) heldSince = null;
      else if (heldSince === null) { heldSince = now(); firstsThen = stats.firsts; }
      here = 0; looked = heldHere = false;
    },
  };
}

/** A program that cost more than this many frames' share does not hold the next one back any longer (a slow chip must finish too). */
export const OWED_FRAMES = 4;
/**
 * The rule for Safari's engine. There the page itself stands still at the end of every frame until the graphics process has
 * taken in all of its commands: a marker is always passed by the next frame and tells nothing, and a frame with ten new
 * programs is one stop of half a second. So each new program is timed by itself: settle() asks one question right behind
 * its first draw, which is answered when the program is finished. That time is owed, and paid back costMs() a frame (half of
 * the frame's own time, where frames are slow); a new one goes out while less than a frame's share is owed. A frame without
 * new programs asks nothing.
 */
export function createTimedPace({ settle, now = () => performance.now(), costMs = () => COST_MS }) {
  const stats = { on: true, timed: true, firsts: 0, held: 0, allowance: 1, price: FIRST_PRICE, usual: 0, longest: 0, ms: 0 };
  let owed = 0, last = now(), here = 0; // (here: what this frame's new programs cost)
  return {
    stats,
    behind: () => owed >= costMs(),
    clear: () => true,
    impatient: () => false,
    hold() { stats.held++; },
    note() { stats.firsts++; },
    may() {
      if (owed >= costMs()) { stats.held++; return false; }
      stats.firsts++;
      return true;
    },
    /** Right behind the first draw of a program. */
    drawn() {
      const t0 = now(); settle();
      const ms = now() - t0, share = costMs();
      here += ms;
      owed = Math.min(owed + ms, share * OWED_FRAMES);
      stats.ms += ms; stats.longest = Math.max(stats.longest, ms);
      stats.price = ms > stats.price ? ms : stats.price + (ms - stats.price) * 0.5;
      stats.allowance = Math.max(1, Math.min(MOST, Math.ceil(share / Math.max(stats.price, 0.1))));
    },
    frame() {
      const t = now(), own = t - last - here;
      owed = Math.max(0, owed - Math.max(costMs(), own / 2));
      last = t; here = 0;
    },
  };
}

/** On a real context. Off in Safari's engine, where asking for a marker stops the page as well; ?firstPace=1 or 0 decides,
 *  ?firstPace=timed is the rule for Safari's engine. */
export function installFirstDrawPace(gl, { safari = false, flag = null, costMs, stored } = {}) {
  if (flag === 'timed' && typeof gl?.getError === 'function') return createTimedPace({ costMs, settle: () => { gl.getError(); } });
  if (flag === '0' || (safari && flag !== '1') || typeof gl?.fenceSync !== 'function') return null;
  return createFirstDrawPace({
    costMs, stored,
    fence: () => { const s = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0); gl.flush(); return s; },
    passed: (s) => !s || gl.isContextLost() || gl.getSyncParameter(s, gl.SYNC_STATUS) === gl.SIGNALED,
    drop: (s) => { if (s) gl.deleteSync(s); },
  });
}
