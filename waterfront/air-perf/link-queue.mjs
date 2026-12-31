// The graphics programs that somebody misses go to the chip first (2026-12-25).
//
// A browser links the programs of a page in the order in which they were asked for, only two or three at a time: about 0.1 s
// each for a lit one on an M5 Max. A first visit asks for some 300. Most of them belong to things that nobody sees yet, and what
// the next picture needed stood behind those: the loading photo stayed 13 s after the first picture for that row alone.
//
// So the game keeps the row itself. A new program waits here, and MOST at a time are with the browser. The levels:
//   0  what the photo waits for: the last picture, or its shadows, left out something that somebody would miss. It goes at
//      once: all of it is needed, and the linkers must not run dry while the page builds the rest of the start for a second or two.
//      (With `inTurn` it only goes before the others. Safari's engine: a question of the page to the graphics process waits for all that was sent
//      before it, and after 15 s of such a wait the browser takes the graphics away. 160 programs went out in one go there, issue 909.
//      So only the row asks there, all that are with the browser in one go, and it does that before it sends more);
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
/** Questions "is it linked?" in one frame. */
const ASKS = 6;
export const LEVELS = 4;

export function createLinkQueue({ gl, inTurn = false, linked = () => {} }) {
  const compile = gl.compileShader, link = gl.linkProgram;
  const rows = Array.from({ length: LEVELS }, () => new Set()), at = new Map(); // three's programs that wait -> their level
  const shaders = new Set(); // held back
  let made = [], making = 0, on = false; // made: the browser's programs of the making() that runs, not in three's list yet
  let sent = []; // with the browser, the first one first
  const stats = { held: 0, sent: 0, now: 0, rows: [], asked: 0 }; // (now: sent because somebody used them; rows: how many wait in each level; asked: ms that the last questions took)
  const send = (program) => {
    for (const shader of gl.getAttachedShaders(program) ?? []) if (shaders.delete(shader)) compile.call(gl, shader);
    link.call(gl, program);
  };
  const gone = (p) => p.program === undefined;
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
    /** From now on programs wait for their turn. (Until then each goes to the browser at once: what every picture ends with.) */
    begin() { on = true; },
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
      const i = made.indexOf(p.program);
      if (i < 0) { if (p.program !== undefined) sent.push(p); return; }
      made.splice(i, 1);
      at.set(p, LEVELS - 1); rows[LEVELS - 1].add(p); stats.held++;
      for (const name of ['getUniforms', 'getAttributes']) {
        const own = p[name], guard = p[name] = function () {
          if (at.has(p)) { stats.now++; release(p); }
          if (p[name] === guard) p[name] = own;
          return own.call(p);
        };
      }
      const ready = p.isReady, guard = p.isReady = function () {
        if (at.has(p)) return false;
        if (p.isReady === guard) p.isReady = ready;
        return ready.call(p);
      };
    },
    /** (inTurn: also one that the browser has, until the row has heard that it is linked. linked(p) is told then, before more is sent.) */
    waits: (p) => at.has(p) || (inTurn && sent.includes(p)),
    /** Somebody needs it: the level (see above). It only moves forward. */
    want(p, level) {
      const was = at.get(p);
      if (was === undefined || level >= was) return;
      if (level === 0 && !inTurn) { release(p); return; }
      rows[was].delete(p); rows[level].add(p); at.set(p, level);
    },
    /** Once a frame. mayAsk: the chip is idle, a question is answered at once. levels: only the first so many go now. */
    frame(mayAsk, most = MOST, levels = LEVELS) {
      if (mayAsk) {
        let asks = 0;
        const t0 = performance.now(), done = [];
        sent = sent.filter((p) => !gone(p) && (asks >= (inTurn ? MOST : ASKS) || (asks++, !(p.isReady() && done.push(p)))));
        stats.asked = performance.now() - t0;
        done.forEach(linked);
      }
      for (const row of rows.slice(0, levels)) for (const p of row) { if (sent.length >= most) break; release(p); }
      stats.rows = rows.map((row) => row.size);
    },
    get left() { return at.size; },
    get flying() { return sent.length; },
  };
}
