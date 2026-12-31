// The graphics programs that somebody misses go to the chip first (2026-12-25).
//
// A browser links the programs of a page in the order in which they were asked for, only two or three at a time: about 0.1 s
// each for a lit one on an M5 Max. A first visit asks for some 300. Most of them belong to things that nobody sees yet, and what
// the next picture needed stood behind those: the loading photo stayed 13 s after the first picture for that row alone.
//
// So the game keeps the row itself. A new program waits here, and MOST at a time are with the browser. The levels:
//   0  what the photo waits for: the last picture, or its shadows, left out something that somebody would miss. It goes at
//      once: all of it is needed, and the linkers must not run dry while the page builds the rest of the start for a second or two.
//      (Only before the others, no more at once than those, while nobody waits yet, or in Safari's engine: `rush`, turn());
//   1  what else that picture left out;
//   2  what is needed soon: along the way of the first half minute, near a drive;
//   3  everything else, in the order in which it came.
//
// It works below three.js: the shaders and the link of a program that three makes while making() runs are held back. For three
// it is then a program that is not linked yet. Somebody who uses it all the same (getUniforms) sends it at once.

/** With the browser at once: work for its linkers until the page can ask again (first draws keep the graphics process busy for 0.4 s). */
export const MOST = 12;
/** Before the first picture the page asks nobody for a second or two. */
export const MOST_AHEAD = 40;
/** Beside a drive: the linkers share the processor with the game. */
export const MOST_IN_PLAY = 4;
/** A slow computer's first start, while the start menu stands in front: a question of the page waits for all that the browser has, and an answer to a press with it
 *  (4 to 7 s with sixty, up to 3 s with twelve, under 1 s with four: Windows, four processors, 2026-12-31). */
export const MOST_BEHIND_MENU = 4;
/** Questions "is it linked?" in one frame. */
const ASKS = 6;
export const LEVELS = 4;

/** Safari's engine: a question that took longer than this waited for programs. */
const WAITED_MS = 30;
/** Before a drive: a few at first, then as many as this browser makes in LOT_MS (12 would stop the page for 1.1 s on an M2 Pro, and for longer on a slower Mac). */
const FIRST_LOT = 4, LOT_MS = 600;
/** In a drive a question that waited is a step back: one program fewer goes at once, or with one only, the next question comes so much later. After so many that did
 *  not wait there is a step forward again. */
const CALM = 20;

/** read(program): asks for a linked program's uniforms and attributes. Given only where the row goes on with turn(), not with frame().
 *  known(program): somebody else has read one that the browser still had. (a draw does when a material changes in view)
 *  rush(): somebody waits now, and what the photo waits for goes at once. */
export function createLinkQueue({ gl, read = null, known = () => {}, rush = () => read === null }) {
  const compile = gl.compileShader, link = gl.linkProgram;
  const rows = Array.from({ length: LEVELS }, () => new Set()), at = new Map(); // three's programs that wait -> their level
  const shaders = new Set(); // held back
  let made = [], making = 0, on = false, over = false; // made: the browser's programs of the making() that runs, not in three's list yet
  let sent = []; // with the browser, the first one first
  // (turn(): linked, but not read yet; the next question; when the last ones went out, and when they must be made; so many go at once before a drive; in it, and so much later is the question)
  let unread = [], askAt = 0, sentAt = 0, doneBy = 0, lot = FIRST_LOT, few = 0, later = 0, calm = 0;
  const own = new WeakMap(); // (turn(): a program -> its own isReady)
  const stats = { held: 0, sent: 0, now: 0, rows: [] }; // (now: sent because somebody used them; rows: how many wait in each level)
  const send = (program) => {
    for (const shader of gl.getAttachedShaders(program) ?? []) if (shaders.delete(shader)) compile.call(gl, shader);
    link.call(gl, program);
  };
  const gone = (p) => p.program === undefined;
  /** (With turn() also one that the browser has, until it is read: nobody else asks about it.) */
  const waits = (p) => at.has(p) || (read !== null && (sent.includes(p) || unread.includes(p)));
  function release(p) {
    rows[at.get(p)].delete(p); at.delete(p);
    if (gone(p)) return false; // (three let it go with its last material)
    send(p.program); sent.push(p); stats.sent++;
    return true;
  }
  gl.compileShader = function (shader) { if (making && on) shaders.add(shader); else compile.call(this, shader); };
  gl.linkProgram = function (program) { if (making && on) made.push(program); else link.call(this, program); };
  return {
    stats,
    /** From now on programs wait for their turn, until end(). (Until then each goes to the browser at once: what every picture ends with.) */
    begin() { on = !over; },
    /** For good. The browser took the graphics away and gave them back: what waits here belongs to the old ones, and three starts a list of its own. */
    end() { on = false; over = true; for (const row of rows) row.clear(); at.clear(); shaders.clear(); made = []; sent = []; unread = []; },
    /** Programs that three makes while run() runs wait here. */
    making(run) {
      making++;
      try { return run(); } finally {
        // (not one of three's: it goes as it always did)
        if (--making === 0 && made.length) { const rest = made; made = []; for (const program of rest) send(program); }
      }
    },
    /** A new program in three's list. */
    adopt(p) {
      const i = made.indexOf(p.program), ready = p.isReady;
      if (i < 0) { if (p.program === undefined) return; sent.push(p); if (read === null) return; }
      else { made.splice(i, 1); at.set(p, LEVELS - 1); rows[LEVELS - 1].add(p); stats.held++; }
      for (const name of ['getUniforms', 'getAttributes']) {
        const own = p[name], guard = p[name] = function () {
          if (at.has(p)) { stats.now++; release(p); }
          if (p[name] === guard) p[name] = own;
          const answer = own.call(p);
          // (with turn(): it is read now, whoever asked, and nothing waits for the row any more)
          if (read !== null && waits(p)) { sent = sent.filter((q) => q !== p); unread = unread.filter((q) => q !== p); known(p); }
          return answer;
        };
      }
      // (three asks every 10 ms about what it compiles)
      own.set(p, ready);
      const guard = p.isReady = function () {
        if (waits(p)) return false;
        if (p.isReady === guard) p.isReady = ready;
        return ready.call(p);
      };
    },
    waits,
    /** Somebody needs it: the level (see above). It only moves forward. */
    want(p, level) {
      const was = at.get(p);
      if (was === undefined || level >= was) return;
      if (level === 0 && rush()) { release(p); return; }
      rows[was].delete(p); rows[level].add(p); at.set(p, level);
    },
    /** Once a frame. mayAsk: the chip is idle, a question is answered at once. levels: only the first so many go now. */
    frame(mayAsk, most = MOST, levels = LEVELS) {
      if (mayAsk) {
        let asks = 0;
        sent = sent.filter((p) => !gone(p) && (asks >= ASKS || (asks++, !p.isReady())));
      }
      if (rush()) for (const p of rows[0]) release(p);
      for (const row of rows.slice(0, levels)) for (const p of row) { if (sent.length >= most) break; release(p); }
      stats.rows = rows.map((row) => row.size);
    },
    /**
     * Safari's engine instead: once a frame, and between two pieces of the start. Any question of the page to the graphics process waits there for
     * all that was sent before it, and after 15 s of such a wait the browser takes the page's graphics away. 160 programs went out in one go at the
     * start, and on a first visit a Mac was busy with them for just that long (issue 909). So: one question for all that the browser has; what is linked is
     * read, for `readMs` (later that waits for all that was sent since); when all of it is read the next ones go. Then the page has as long for its own work as
     * the question took, and `restMs` at least. drive: as many as it makes in that time, and no question before they must be made, those of before the drive too.
     */
    turn({ restMs, readMs = Infinity, drive = false }) {
      const t0 = performance.now();
      if (!drive) few = later = 0; else few ||= Math.max(1, Math.floor(lot * restMs / LOT_MS));
      if (!unread.length) {
        if (t0 < askAt || (drive && sent.length && t0 < doneBy)) return;
        const had = sent.length;
        sent = sent.filter((p) => !gone(p) && !((own.get(p) ?? p.isReady).call(p) && unread.push(p)));
        const asked = performance.now() - t0, waited = asked > WAITED_MS;
        // (a question that waited ends when the last of them is made; another one says only that they took no longer than this)
        if (had) { lot = Math.max(waited ? 1 : lot, Math.min(MOST, Math.floor(LOT_MS * had / (t0 + asked - sentAt)))); calm = waited ? CALM : calm - 1; }
        if (had && drive && waited) { if (few > 1) few = Math.max(1, Math.min(few, had) - 1); else later = Math.min(LOT_MS - restMs, Math.max(later, asked)); }
        else if (had && drive && calm < 0) { if (later) { later = 0; calm = CALM; } else few = Math.min(MOST_IN_PLAY, few + 1); }
        askAt = t0 + asked + Math.max(restMs, asked);
      }
      const from = performance.now();
      while (unread.length) { const p = unread.shift(); if (!gone(p)) read(p); if (performance.now() - from >= readMs) break; }
      if (unread.length) return;
      if (!sent.length) sentAt = performance.now();
      doneBy = sentAt + (drive ? restMs + later : LOT_MS);
      this.frame(false, drive ? few : lot);
    },
    get left() { return at.size; },
    get flying() { return sent.length; },
  };
}
