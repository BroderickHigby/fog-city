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
//
// late() (2026-12-30): nobody sees a picture behind the loading photo, so the browser does not wait for it, as it does in play. On a slow chip
// they pile up in the graphics process, and the next question to it waits for all of them, and with it the page and the start menu (a phone's
// page on a computer without a chip, in Golden Gate Park: two minutes). So main.js sends the next one there only when the chip is not late.

/** Markers older than this mean that the graphics process is behind. */
export const BEHIND_MS = 40;
/** What a frame's new programs may cost over a frame without any: in a drive, in the menu, and while the menu waits for
 *  the city (its picture is drawn four times a second then: main.js SETTLE_DRAW_MS). */
export const COST_MS = 24, MENU_COST_MS = 60, SETTLE_COST_MS = 200;
/** The price of a new program in ms: the first guess, and under which nothing has to wait for one (they are stored). */
export const FIRST_PRICE = 6, CHEAP_PRICE = 1.5;
/** Behind the loading photo nobody sees a picture, and the page builds the city while the graphics process makes the programs
 *  of the last one (behind-photo.mjs): so a picture may bring this much work, and the first guess is a high one. */
export const PHOTO_COST_MS = 400, PHOTO_PRICE = 30;
/** There, on average, a program that is stored from an earlier visit costs less than this (ms); a new one 30 to 50 (Mac M5 Max). */
export const STORED_PRICE = 6;
export const MOST = 256;
/** The pictures on their way need longer than this (ms): the chip is late. (Longer than the programs of a picture may take, so a quick chip never is.) */
export const LATE_MS = 600;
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
    /** Somebody else knows it (behind the loading photo the questions are quick on every visit, the first draws are not). */
    tell(stored) { dear = !stored; if (stored) while (last.length < STORED_READS) last.push(0); },
  };
}

/** The rule without a graphics context (tests drive it). fence() returns a marker, passed(marker) whether it is behind us. */
export function createFirstDrawPace({ fence, passed, drop = () => {}, now = () => performance.now(), costMs = () => COST_MS, stored = () => false }) {
  const marks = []; // { mark, at, firsts, links, sends: so many pictures of the game and for it went out in its frame, looks: how often it was not passed yet }
  const stats = { on: true, firsts: 0, held: 0, allowance: 0, price: FIRST_PRICE, usual: 0, longest: 0, made: 0, cost: 0 };
  let over = 0, overLinks = false; // (went out while eight markers were on the way: they belong to the next marker, never to an earlier one)
  let here = 0, usual = null, price = FIRST_PRICE, looked = false, heldSince = null, firstsThen = 0, heldHere = false;
  let overSends = 0, each = 0, passedAt = -Infinity; // (each: ms that one of the last ones took the chip; passedAt: a marker was seen to be passed then)
  /** As many as fit into a frame's cost at this price. */
  const allowance = () => stored() ? MOST : Math.max(1, Math.min(MOST, Math.floor(Math.max(costMs(), (usual ?? 0) / 2) / Math.max(price, 0.01))));
  /** Once a frame: which markers are passed, and what the new programs behind them cost. */
  function look() {
    if (looked) return;
    looked = true;
    const from = marks[0]?.at;
    let done = 0, any = false;
    while (marks.length && passed(marks[0].mark)) {
      const { mark, at, firsts, sends, looks } = marks.shift();
      drop(mark);
      any = true; done += sends;
      const lag = now() - at;
      if (firsts === 0) usual = usual === null ? Math.min(lag, BEHIND_MS) : usual + (Math.min(lag, usual * 2 + 1) - usual) * (lag < usual ? 0.3 : 0.05); // (one long stop is not the usual)
      else {
        // (passed by the very next frame: no cost that anyone can see, however long that frame was)
        const cost = looks === 0 ? 0 : lag - (usual ?? 0);
        stats.longest = Math.max(stats.longest, Math.round(cost));
        stats.made += firsts; stats.cost += cost;
        // (a dear one counts at once; cheap ones bring the price down step by step, slowly where dear ones were seen: some
        // programs are small, and many of the others behind them would stop the page)
        const p = cost / firsts;
        price = p > price ? p : price + (p - price) * (stats.longest > SEEN_DEAR_MS ? 0.15 : 0.5);
      }
      stats.price = Math.round(price * 10) / 10; stats.allowance = allowance(); stats.usual = Math.round(usual ?? 0);
    }
    if (done) each = (now() - Math.max(from, passedAt)) / done;
    if (any) passedAt = now();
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
    /** Every new program that was drawn is made. (Others may still be linked: that is done beside it, and no question waits for them.) */
    made() { look(); return here === 0 && over === 0 && !marks.some((x) => x.firsts > 0); },
    /** Would another picture only wait in the line? */
    late() {
      look();
      const sends = marks.reduce((n, m) => n + m.sends, overSends);
      return sends > 0 && (sends * each > LATE_MS || now() - (marks[0]?.at ?? Infinity) > LATE_MS);
    },
    /** What a new program costs here: a first guess, or a time that was measured. */
    guess(ms) { price = ms; stats.price = Math.round(ms * 10) / 10; stats.allowance = allowance(); },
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
    /** Once a frame, after its draws. links: programs were sent off to be linked in it. sends: pictures of the game, and those that things wear, went out in it. */
    frame(links = false, sends = 0) {
      look();
      over += here; overLinks ||= links; overSends += sends;
      if (marks.length < 8) { marks.push({ mark: fence(), at: now(), firsts: over, links: overLinks, sends: overSends, looks: 0 }); over = overSends = 0; overLinks = false; }
      if (!heldHere) heldSince = null;
      else if (heldSince === null) { heldSince = now(); firstsThen = stats.firsts; }
      here = 0; looked = heldHere = false;
    },
  };
}

/** On a real context. Off in Safari's engine, where asking for a marker stops the page as well; ?firstPace=1 or 0 decides. */
export function installFirstDrawPace(gl, { safari = false, flag = null, costMs, stored } = {}) {
  if (flag === '0' || (safari && flag !== '1') || typeof gl?.fenceSync !== 'function') return null;
  return createFirstDrawPace({
    costMs, stored,
    fence: () => { const s = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0); gl.flush(); return s; },
    passed: (s) => !s || gl.isContextLost() || gl.getSyncParameter(s, gl.SYNC_STATUS) === gl.SIGNALED,
    drop: (s) => { if (s) gl.deleteSync(s); },
  });
}
