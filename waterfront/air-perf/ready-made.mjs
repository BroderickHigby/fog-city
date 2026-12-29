// The graphics programs of the start are made while the page builds the street (2026-12-25).
//
// load-time/program-list.mjs has the texts of the programs that this start draws, in the order in which it needs them. Here the
// browser gets them as soon as the canvas is there, seconds before three.js knows that it will need them: on the first page
// already (load-time/early-programs.mjs), or as soon as the game's code runs (open-ready-made.mjs).
//   1. a program is compiled and linked: the browser does that beside the page, two or three at a time;
//   2. it is drawn once, three points of nothing into a picture of 4 x 4 pixels, with the state of the chip that the game will
//      have: a Mac makes the chip's own version of a program at that moment, one after the other in its graphics process. That is
//      the longest part of a first start (8 s at the Ferry Building, 34 ms each), so this process gets the next ones before it is
//      done with the last. But what the page asks it waits for all that is on its way. So all linked programs are asked what they
//      read in one go, in a moment when nothing is; drawing them later needs no question;
//   3. when three.js makes a program with the same texts, it gets this one (load-time/three-thrift.mjs asks take()). One whose turn
//      has not come yet keeps its place in the row: for three it is then a program that is not linked yet. Somebody who misses it in
//      the picture sends it at once (want()), and so does somebody who uses it all the same.
// A program that is not in the list is made as before. Nothing here changes a picture: each state of the chip that is changed is
// put back. (No three.js in this file: the first page has it, too.)

import { STORED_PRICE, STORED_READS } from './first-draw-pace.mjs';

/** While the page builds the street, so many programs are with the browser at once: work for its linkers until somebody comes by again. */
export const AT_ONCE = 60;
/** So much work for the graphics process is on its way then (ms), at most: enough until somebody comes by again, in a long task too. */
export const AHEAD_MS = 700;
/** Behind the loading photo, when the game draws too: with the browser at once, and on the way (what the page asks may wait for so long).
 *  after: at once when the photo's part is done. It goes soon, and a question in the drive would wait for all that is with the browser then. */
export const BESIDE = { atOnce: 24, after: 8, ahead: 350 };
/** Drawn in one go at most: the page needs some time for each, too. */
export const DRAWS = 24;
/** The game's own questions have a turn this often (ms), when it has some: until then the next draws follow the last ones without a gap. */
export const ASK_EVERY_MS = 300;
/** So many programs that are not on the list may be with the browser meanwhile (link-queue.mjs). */
export const OTHERS = 4;
/** The texts of this browser are others (another chip, another quality) when three.js asked so often and most answers were no. */
export const ENOUGH = 24;
/** So long after the photo (ms) the programs stay that nobody has asked for. */
export const KEEP_MADE_MS = 90000;
/** Questions "is it linked?" in one go. */
const ASKS = 24;
/** Linked programs that are asked what they read, in one go: 20 ms on a Mac. */
const READS = 100;
const SIZE = 4, NUMBERS = 4096, TRIANGLES = 4, DONE = 0x91b1, DEPTH = 0x8d00, STENCIL = 0x8d20, DEPTH_STENCIL = 0x821a;
/** While the page builds the street, somebody comes by this often (ms), and between two long pieces of it (turn()). */
export const EVERY_MS = 8;
/** What the graphics process needs (ms): for the first draw of a program, as a guess (a Mac: 34; it learns from them), and to take in the texts of one. */
const DRAW_MS = 30, SEND_MS = 1;
/** It may grow to this. */
const MOST_MS = 160;

/** The kinds of picture that a shader reads: each needs a place of its own, and a picture of its kind there. */
const KINDS = new Map([
  [0x8b5e, 'TEXTURE_2D'], [0x8b5f, 'TEXTURE_3D'], [0x8b60, 'TEXTURE_CUBE_MAP'], [0x8dc1, 'TEXTURE_2D_ARRAY'], // numbers
  [0x8b62, 'TEXTURE_2D'], [0x8dc5, 'TEXTURE_CUBE_MAP'], [0x8dc4, 'TEXTURE_2D_ARRAY'], // compared depths
  [0x8dca, 'TEXTURE_2D'], [0x8dcb, 'TEXTURE_3D'], [0x8dcc, 'TEXTURE_CUBE_MAP'], [0x8dcf, 'TEXTURE_2D_ARRAY'], // whole numbers
  [0x8dd2, 'TEXTURE_2D'], [0x8dd3, 'TEXTURE_3D'], [0x8dd4, 'TEXTURE_CUBE_MAP'], [0x8dd7, 'TEXTURE_2D_ARRAY'], // and those without a sign
].map(([type, target], unit) => [type, { target, unit }]));
const BINDING = { TEXTURE_2D: 'TEXTURE_BINDING_2D', TEXTURE_3D: 'TEXTURE_BINDING_3D', TEXTURE_CUBE_MAP: 'TEXTURE_BINDING_CUBE_MAP', TEXTURE_2D_ARRAY: 'TEXTURE_BINDING_2D_ARRAY' };

/**
 * `programs`: [{ vertex, pixel, first, states }], texts and states in full; the loading photo waits for the first `photo` of them.
 * msaa: the samples of the game's own picture here. putBack(): three.js sets the blending and the color mask of the chip again, as it has them in its own notes,
 * and notes that no program is in use.
 */
export function createReadyMade({ gl, programs, photo = programs.length, msaa = 4, onDrawn = () => {}, putBack = () => {}, stats = {}, now = () => performance.now() }) {
  const rows = programs.map((p, i) => ({ ...p, awaited: i < photo, program: null, shaders: [], sent: false, linked: false, tried: false, drawn: false, missed: false, user: null }));
  const known = new Map(); // vertex text -> pixel text -> the row
  for (const row of rows) (known.get(row.vertex) ?? known.set(row.vertex, new Map()).get(row.vertex)).set(row.pixel, row);
  // (their way: waiting for the browser, sent to it, linked, read: ready to be drawn)
  let waiting = rows.slice(), sent = [], linked = [], ready = [], over = false, draws = true;
  const boxes = new Map();
  Object.assign(stats, { listed: rows.length, photo: Math.min(photo, rows.length), sent: 0, linked: 0, drawn: 0, met: 0, early: 0, wanted: 0, other: 0, refused: 0, over: null, photoLinked: null, photoDrawn: null, went: [] });
  const byProgram = new Map();

  /** The browser's program with its texts. It has nothing to do for it yet. */
  function prepare(row) {
    row.program = gl.createProgram();
    for (const [kind, text] of [[gl.VERTEX_SHADER, row.vertex], [gl.FRAGMENT_SHADER, row.pixel]]) {
      const shader = gl.createShader(kind);
      gl.shaderSource(shader, text); gl.attachShader(row.program, shader);
      row.shaders.push(shader);
    }
    if (row.first) gl.bindAttribLocation(row.program, 0, row.first);
    byProgram.set(row.program, row);
  }
  function send(row) {
    if (!row.program) prepare(row);
    for (const shader of row.shaders) gl.compileShader(shader);
    gl.linkProgram(row.program);
    row.sent = true; sent.push(row); stats.sent++;
  }
  /** Before its turn. */
  function sendNow(row) { waiting = waiting.filter((r) => r !== row); stats.wanted++; send(row); }
  /** How fast it goes here, for a measurement: [ms, linked, drawn] with every 25th one, and when the photo's part was ready. */
  function noteTimes() {
    const t = Math.round(now());
    if (stats.linked >= 25 * (stats.went.length + 1)) stats.went.push([t, stats.linked, stats.drawn]);
    if (stats.photoLinked === null && !waiting.some((row) => row.awaited) && !sent.some((row) => row.awaited)) stats.photoLinked = t;
    if (stats.photoLinked !== null && stats.photoDrawn === null && ![...linked, ...ready].some((row) => row.awaited)) stats.photoDrawn = t;
  }

  /** The picture that a state draws into, or null: this chip has no such one. */
  function boxOf({ at, colors }) {
    const key = JSON.stringify([at, colors]);
    if (boxes.has(key)) return boxes.get(key);
    const frame = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
    let whole = true;
    // (depth and stencil in one picture: a browser refuses a frame that has one for each)
    const { [DEPTH]: depth, [STENCIL]: stencil, ...others } = at, both = Boolean(depth && stencil);
    for (const [place, kind] of Object.entries(both ? { ...others, [DEPTH_STENCIL]: depth } : at)) {
      if (!kind) { whole = false; break; }
      const [format, samples] = kind, box = gl.createRenderbuffer();
      gl.bindRenderbuffer(gl.RENDERBUFFER, box);
      // (a picture given as plain RGBA has one byte for each)
      gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples && msaa, format === gl.RGBA ? gl.RGBA8 : format, SIZE, SIZE);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, Number(place), gl.RENDERBUFFER, box);
    }
    gl.drawBuffers(colors.map((on, i) => (on ? gl.COLOR_ATTACHMENT0 + i : gl.NONE)));
    if (whole) whole = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    if (!whole) gl.deleteFramebuffer(frame);
    boxes.set(key, whole ? frame : null);
    return boxes.get(key);
  }

  const pictures = new Map(); // the kind of a shader's picture -> the smallest one
  function pictureFor(type, { target }) {
    if (pictures.has(type)) return pictures.get(type);
    const texture = gl.createTexture(), t = gl[target], shadow = [0x8b62, 0x8dc5, 0x8dc4].includes(type);
    const [inside, format, kind] = shadow ? [gl.DEPTH_COMPONENT24, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT]
      : type >= 0x8dd2 ? [gl.R32UI, gl.RED_INTEGER, gl.UNSIGNED_INT] : type >= 0x8dca ? [gl.R32I, gl.RED_INTEGER, gl.INT] : [gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE];
    gl.bindTexture(t, texture);
    if (target === 'TEXTURE_3D' || target === 'TEXTURE_2D_ARRAY') gl.texImage3D(t, 0, inside, 1, 1, 1, 0, format, kind, null);
    else for (let i = 0; i < (target === 'TEXTURE_CUBE_MAP' ? 6 : 1); i++) gl.texImage2D(target === 'TEXTURE_CUBE_MAP' ? gl.TEXTURE_CUBE_MAP_POSITIVE_X + i : t, 0, inside, 1, 1, 0, format, kind, null);
    gl.texParameteri(t, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(t, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    if (shadow) gl.texParameteri(t, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
    pictures.set(type, texture);
    return texture;
  }

  let numbers = null;
  /** What a linked program reads, and the pictures that it draws into. The browser keeps the answers: three.js gets them at once, too. */
  function look(row) {
    const { program } = row;
    row.reads = [];
    row.boxes = [];
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return;
    for (let i = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS) - 1; i >= 0; i--) {
      const { name, type, size } = gl.getActiveUniform(program, i), kind = KINDS.get(type);
      if (kind) row.reads.push([gl.getUniformLocation(program, name), new Array(size).fill(kind.unit), type, kind]);
    }
    row.boxes = row.states.map((state) => boxOf(state.into));
  }
  /** Draws it once in each of its states. Nothing is asked here: the answer would wait for the draws before it. False: this chip has no such picture. */
  function draw(row) {
    const { program } = row;
    if (!row.boxes.some(Boolean)) return false;
    gl.useProgram(program);
    for (const [place, units, type, kind] of row.reads) {
      gl.uniform1iv(place, units);
      gl.activeTexture(gl.TEXTURE0 + kind.unit);
      borrow(kind);
      gl.bindTexture(gl[kind.target], pictureFor(type, kind));
    }
    for (const [i, { kind, blend, mask, cover, shape }] of row.states.entries()) {
      const box = row.boxes[i];
      if (!box) continue;
      gl.bindFramebuffer(gl.FRAMEBUFFER, box);
      if (blend) { gl.enable(gl.BLEND); gl.blendFuncSeparate(blend[0], blend[1], blend[2], blend[3]); gl.blendEquationSeparate(blend[4], blend[5]); } else gl.disable(gl.BLEND);
      gl.colorMask(Boolean(mask & 1), Boolean(mask & 2), Boolean(mask & 4), Boolean(mask & 8));
      if (cover) gl.enable(gl.SAMPLE_ALPHA_TO_COVERAGE); else gl.disable(gl.SAMPLE_ALPHA_TO_COVERAGE);
      const layout = gl.createVertexArray();
      gl.bindVertexArray(layout);
      for (const [name, column, size, type, normalized, whole, stride, offset, step] of shape) {
        const place = gl.getAttribLocation(program, name) + column;
        if (place < column) continue;
        gl.enableVertexAttribArray(place);
        if (whole) gl.vertexAttribIPointer(place, size, type, stride, offset); else gl.vertexAttribPointer(place, size, type, normalized, stride, offset);
        if (step) gl.vertexAttribDivisor(place, step);
      }
      gl.drawArraysInstanced(kind, 0, kind === TRIANGLES ? 3 : 2, 1);
      gl.deleteVertexArray(layout);
    }
    return true;
  }

  // What is changed for these draws, and how it was before.
  let borrowed = null;
  function borrow({ target, unit }) { const key = target + unit; if (!borrowed.has(key)) borrowed.set(key, [gl.TEXTURE0 + unit, gl[target], gl.getParameter(gl[BINDING[target]])]); }
  function aside(run) {
    // (what the browser itself knows. It would have to ask the graphics process for the blending and the color mask: putBack())
    const ask = (name) => gl.getParameter(gl[name]);
    const layout = ask('VERTEX_ARRAY_BINDING'), array = ask('ARRAY_BUFFER_BINDING'), draws = ask('DRAW_FRAMEBUFFER_BINDING'), reads = ask('READ_FRAMEBUFFER_BINDING');
    const box = ask('RENDERBUFFER_BINDING'), unit = ask('ACTIVE_TEXTURE'), on = ['SAMPLE_ALPHA_TO_COVERAGE', 'SCISSOR_TEST'].map((name) => [gl[name], gl.isEnabled(gl[name])]);
    borrowed = new Map();
    try {
      gl.disable(gl.SCISSOR_TEST);
      if (!numbers) { gl.bindBuffer(gl.ARRAY_BUFFER, numbers = gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, NUMBERS, gl.STATIC_DRAW); }
      gl.bindBuffer(gl.ARRAY_BUFFER, numbers);
      run();
    } finally {
      for (const [place, target, texture] of borrowed.values()) { gl.activeTexture(place); gl.bindTexture(target, texture); }
      gl.activeTexture(unit); gl.bindVertexArray(layout); gl.bindBuffer(gl.ARRAY_BUFFER, array); gl.bindRenderbuffer(gl.RENDERBUFFER, box);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, draws); gl.bindFramebuffer(gl.READ_FRAMEBUFFER, reads);
      for (const [what, was] of on) if (was) gl.enable(what); else gl.disable(what);
      gl.useProgram(null); // (not the one of before: three may have let it go since, and sets the next one itself: putBack())
      putBack();
    }
  }

  // What is on its way to the graphics process, the oldest first: [{ sign, at, drawn, texts }]. A fence behind it says when it is done, but
  // that answer only changes from one task of the page to the next, and building the street has tasks of a second and more: inside one
  // of them a guess has to do.
  let way = [], askedAt = 0, seen = 0; // (seen: somebody saw then that the oldest one was not done)
  let begun = [0, 0]; // (the oldest one is in work since then: not before the first, not after the second)
  let price = DRAW_MS, learned = [DRAW_MS * 4, 4], cost = 0, counted = 0; // (what a draw costs: learned from the last ones, [ms, draws])
  function setFence(drawn, texts = 0) {
    way.push({ sign: gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0), at: now(), drawn, texts }); gl.flush();
  }
  /** So many of the oldest ones are done, since some time between `from` and `to`. */
  function done(many, from, to) {
    const its = way.splice(0, many), drawn = its.reduce((n, w) => n + w.drawn, 0), { at } = its[0];
    const least = Math.max(0, from - Math.max(begun[1], at)), most = Math.max(0, to - Math.max(begun[0], at)), known = most - least < 2 * EVERY_MS;
    for (const { sign } of its) gl.deleteSync(sign);
    begun = [from, to];
    if (!drawn) return;
    const ms = known ? (least + most) / 2 : Math.min(most, Math.max(least, price * drawn)), fades = 0.9 ** drawn, cheap = STORED_PRICE * drawn;
    learned = [learned[0] * fades + ms, learned[1] * fades + drawn];
    price = Math.min(MOST_MS, Math.max(1, learned[0] / learned[1]));
    // (are the versions stored from an earlier visit? That is plain if the time was short, or long enough, or known well)
    if (most < cheap || least >= cheap || known) { cost += (least + most) / 2; counted += drawn; }
  }
  function lookAtFences(guess) {
    const t = now(), open = way.findIndex(({ sign }) => !gl.isContextLost() && gl.getSyncParameter(sign, gl.SYNC_STATUS) !== gl.SIGNALED), many = open < 0 ? way.length : open;
    if (many) done(many, Math.min(t, Math.max(seen, way[0].at)), t);
    if (!guess) seen = t;
  }
  /** So much work is on its way (ms), as far as one can tell. */
  function onItsWay(guess) {
    if (!way.length) return 0;
    const [first, ...others] = way.map((w) => w.drawn * price + w.texts * SEND_MS), since = now() - Math.max(begun[1], way[0].at), rest = others.reduce((ms, w) => ms + w, 0);
    return guess ? Math.max(0, first + rest - since) : Math.max(0, first - since) + rest;
  }
  /** All that is linked is asked what it reads, while nothing is on its way. (If the guess was wrong, the first answer waits, and tells when it was done.) */
  function readLinked() {
    const from = now();
    for (const row of linked.splice(0, READS)) {
      look(row); ready.push(row);
      if (way.length) { const t = now(); done(way.length, t - from > 1 ? t : Math.min(t, Math.max(seen, way[0].at)), t); }
    }
  }
  /** The next ones: what somebody misses first, then what the photo waits for. */
  function drawSome(most) {
    const turn = (row) => (row.missed ? 0 : row.awaited ? 1 : 2), rows = [0, 1, 2].flatMap((t) => ready.filter((row) => turn(row) === t)).slice(0, most);
    let drawn = 0;
    ready = ready.filter((row) => !rows.includes(row));
    for (const row of rows) {
      row.tried = true;
      if (!draw(row)) { stats.refused++; continue; } // (its first draw is the game's own, and has its turn there)
      row.drawn = true; stats.drawn++; drawn++;
      if (row.user) onDrawn(row.user);
    }
    return drawn;
  }
  const gone = (row) => row.user !== null && row.user.program === undefined; // (three let it go with its last material)
  // (what three has got from here already is made in any case)
  function stop(why) { over = true; stats.over = why; const left = waiting; waiting = []; for (const row of left) if (row.user && !gone(row)) send(row); }
  return {
    stats,
    /** three.js makes a program with these texts: this one, or undefined. `first`: the name that it binds to place 0. */
    take(vertex, pixel, first) {
      const row = known.get(vertex)?.get(pixel);
      if (!row || row.first !== (first ?? null)) {
        if (++stats.other >= ENOUGH && stats.other > 2 * stats.met && !over) stop('other texts');
        return undefined;
      }
      known.get(vertex).delete(pixel);
      stats.met++;
      if (!row.program) { stats.early++; prepare(row); }
      return row;
    },
    /** three's own object for a program of this list. True: it was drawn already. Undefined: it is not on the list. */
    adopt(p) {
      const row = byProgram.get(p.program);
      if (!row) return undefined;
      row.user = p;
      if (row.sent) return row.drawn;
      // (the browser would say of a program that was never linked that it has nothing more to do for it)
      for (const name of ['getUniforms', 'getAttributes', 'isReady']) {
        const own = p[name], guard = p[name] = function () {
          if (!row.sent && name === 'isReady') return false;
          if (!row.sent) sendNow(row);
          if (p[name] === guard) p[name] = own;
          return own.call(p);
        };
      }
      return false;
    },
    /** Is this one of the list whose turn has not come? (To be linked, and as long as the photo stands, to be drawn.) */
    waits(p) { const row = byProgram.get(p.program); return row !== undefined && (!row.sent || (draws && !row.tried)); },
    /** Somebody misses it: it goes to the browser now, and is drawn before the others. */
    want(p) { const row = byProgram.get(p.program); if (!row || row.tried) return; row.missed = true; if (!row.sent) sendNow(row); },
    /**
     * Once in a while. most: so many programs may be with the browser. ahead: so much work for the graphics process may be on its way, ms (0: it
     * has something else to do). used(p): three's program p was drawn by the game itself. guess: in the middle of a long task. idle(): runs
     * when nothing is on its way: a question is answered at once then. asks(): the game has one, so nothing more goes out until it had its
     * turn. Returns how many were drawn now.
     */
    step({ most = AT_ONCE, ahead = AHEAD_MS, used = () => false, guess = false, idle = null, asks = () => false } = {}) {
      let polls = 0, texts = 0, drawn = 0;
      sent = sent.filter((row) => {
        if (gone(row)) return false;
        if (polls >= ASKS || (polls++, !gl.getProgramParameter(row.program, DONE))) return true;
        row.linked = true; stats.linked++; if (draws) linked.push(row);
        return false;
      });
      const more = () => { while (waiting.length && sent.length < most) { const row = waiting.shift(); if (gone(row)) continue; send(row); texts++; } };
      const still = (row) => !gone(row) && !(row.user && used(row.user));
      lookAtFences(guess);
      const quiet = guess ? onItsWay(true) === 0 : way.length === 0;
      if (ahead > 0 && quiet && !guess) { idle?.(); askedAt = now(); }
      linked = linked.filter(still); ready = ready.filter(still);
      const waits = !guess && idle !== null && now() - askedAt > ASK_EVERY_MS && asks(), room = waits ? 0 : ahead - onItsWay(guess), reads = quiet && linked.length > 0;
      if (ahead > 0 && (reads || (ready.length && (quiet || room > price / 2)))) aside(() => {
        // (the questions first, while nothing is on its way; the draws last: they are the long work)
        if (reads) readLinked();
        more();
        drawn = drawSome(Math.min(DRAWS, Math.max(1, Math.round(room / price))));
      });
      more();
      if (drawn || texts) setFence(drawn, texts);
      noteTimes();
      return drawn;
    },
    /** The game itself has drawn so many programs for the first time: the next ones wait for these too. */
    after(drawn) { setFence(drawn); },
    /** Is it one of the list that will still be drawn here? */
    sees: (p) => draws && byProgram.get(p.program)?.tried === false,
    /** Do its texts fit this browser? */
    get fits() { return !over; },
    /** The chip's versions are there from an earlier visit: the draws so far cost nothing. */
    get stored() { return counted >= STORED_READS && cost / counted < STORED_PRICE; },
    /** The game goes on with what the first page began: its own onDrawn() and putBack() from now on. */
    goOn(how) { ({ onDrawn, putBack } = how); stats.before = [stats.sent, stats.linked, stats.drawn]; },
    /** Programs of the list that are not made yet, and those that the photo waits for. */
    get left() { return waiting.length + sent.length + linked.length + ready.length; },
    get awaited() { return [waiting, sent, linked, ready].reduce((sum, list) => sum + list.filter((row) => row.awaited).length, 0); },
    /** The graphics process is busy for so long (s), as far as one can tell: [with those that the photo waits for in any case, with all of the list]. null: this
     *  browser's texts are others (load-time/bar.js). */
    get secondsLeft() { const way = onItsWay(true); return over ? null : [this.awaited, this.left].map((many) => (many * price + way) / 1000); },
    /** The game shows in a moment. A draw here would be a stop there: the rest is only linked, and drawn when the scene needs it. */
    shown() { draws = false; linked = []; ready = []; },
    /** What nobody asked for goes. */
    clear() {
      if (!over) stop('done');
      for (const row of rows) if (row.program && !row.user) { gl.deleteProgram(row.program); for (const shader of row.shaders) gl.deleteShader(shader); byProgram.delete(row.program); row.program = null; }
      [sent, linked, ready] = [sent, linked, ready].map((list) => list.filter((row) => row.program)); known.clear();
    },
  };
}
