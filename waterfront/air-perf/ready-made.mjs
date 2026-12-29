// The graphics programs of the start are made while the page builds the street (2026-12-25).
//
// load-time/program-list.mjs has the texts of the programs that this start draws, in the order in which it needs them. Here the
// browser gets them as soon as the canvas is there, seconds before three.js knows that it will need them:
//   1. a program is compiled and linked: the browser does that beside the page, two or three at a time;
//   2. it is drawn once, three points of nothing into a picture of 4 x 4 pixels, with the state of the chip that the game will
//      have: a Mac makes the chip's own version of a program at that moment, one after the other in its graphics process, which
//      has little else to do while the street is built. What the page asks this process waits for these versions, so nothing is
//      asked and nothing drawn until the last ones are done;
//   3. when three.js makes a program with the same texts, it gets this one (load-time/three-thrift.mjs asks take()). One whose turn
//      has not come yet keeps its place in the row: for three it is then a program that is not linked yet. Somebody who misses it in
//      the picture sends it at once (want()), and so does somebody who uses it all the same.
// A program that is not in the list is made as before. Nothing here changes a picture: each state of the chip that is changed is
// put back.

import { AddEquation, AdditiveBlending, Color, CustomBlending, NoBlending, SubtractEquation, ZeroFactor } from 'three';
import { readTexts } from '../load-time/program-list.mjs';
import { inLoadingPhoto } from '../menu-starts/loading-photo.mjs';
import { STORED_PRICE, STORED_READS } from './first-draw-pace.mjs';

/** While the page builds the street, so many programs are with the browser at once: work for its linkers until somebody comes by again. */
export const AT_ONCE = 60;
/** So many are drawn in one go then: some 0.5 s of work for the graphics process. */
export const DRAWS = 12;
/** Behind the loading photo, when the game draws too: with the browser at once, and drawn in one go (what the page asks may wait for so many).
 *  after: at once when the photo's part is done. It goes soon, and a question in the drive would wait for all that is with the browser then. */
export const BESIDE = { atOnce: 24, after: 8, draws: 10 };
/** So many programs that are not on the list may be with the browser meanwhile (link-queue.mjs). */
export const OTHERS = 4;
/** The texts of this browser are others (another chip, another quality) when three.js asked so often and most answers were no. */
export const ENOUGH = 24;
/** So long after the photo (ms) the programs stay that nobody has asked for. */
export const KEEP_MADE_MS = 90000;
/** Questions "is it linked?" in one go. */
const ASKS = 12;
const SIZE = 4, NUMBERS = 4096, TRIANGLES = 4, DONE = 0x91b1, DEPTH = 0x8d00, STENCIL = 0x8d20, DEPTH_STENCIL = 0x821a;
/** While the page builds the street, somebody comes by this often (ms), and between two long pieces of it (turn()). */
const EVERY_MS = 8;
/** The start waits so long for the list at most (ms): it was asked for together with the game's code. */
const LIST_MS = 100;
/** What the graphics process needs, as a guess (ms): for a drawn program, and to take in the texts of one. */
const DRAW_MS = 55, SEND_MS = 4;
/** An answer that took longer (ms) waited for something: the guess was too low. */
const LATE_MS = 8;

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
 * msaa: the samples of the game's own picture here. putBack(): three.js sets the blending and the color mask of the chip again, as it has them in its own notes.
 */
export function createReadyMade({ gl, programs, photo = programs.length, msaa = 4, onDrawn = () => {}, putBack = () => {}, stats = {}, now = () => performance.now() }) {
  const rows = programs.map((p, i) => ({ ...p, awaited: i < photo, program: null, shaders: [], sent: false, linked: false, tried: false, drawn: false, user: null }));
  const known = new Map(); // vertex text -> pixel text -> the row
  for (const row of rows) (known.get(row.vertex) ?? known.set(row.vertex, new Map()).get(row.vertex)).set(row.pixel, row);
  let waiting = rows.slice(), sent = [], linked = [], over = false, draws = true, scale = 1;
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
    if (stats.photoLinked !== null && stats.photoDrawn === null && !linked.some((row) => row.awaited)) stats.photoDrawn = t;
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
    const from = now(), whole = gl.getProgramParameter(program, gl.LINK_STATUS);
    if (now() - from > LATE_MS) scale = Math.min(4, scale * 1.5);
    if (!whole) return;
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
    const program = ask('CURRENT_PROGRAM'), layout = ask('VERTEX_ARRAY_BINDING'), array = ask('ARRAY_BUFFER_BINDING'), draws = ask('DRAW_FRAMEBUFFER_BINDING'), reads = ask('READ_FRAMEBUFFER_BINDING');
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
      gl.useProgram(program);
      putBack();
    }
  }

  // Has the graphics process done what it got from here? A fence says so, but its answer only changes from one task of the page to
  // the next, and building the street has tasks of a second and more: inside one of them a guess has to do.
  let fence = null, freeAt = 0;
  // (what is on its way: since when, when somebody last saw that it was, and how many of them; and what was learned from those before)
  let since = 0, seenAt = 0, behind = 0, cost = 0, counted = 0;
  function setFence(drawn, texts = 0) {
    if (fence) gl.deleteSync(fence); else { since = seenAt = now(); behind = 0; }
    fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0); gl.flush();
    freeAt = Math.max(now(), freeAt) + (drawn * DRAW_MS + texts * SEND_MS) * scale;
    behind += drawn;
  }
  function busy(guess) {
    if (!fence) return false;
    const t = now();
    if (!gl.isContextLost() && gl.getSyncParameter(fence, gl.SYNC_STATUS) !== gl.SIGNALED) { if (guess) return t < freeAt; seenAt = t; return true; }
    // (it was done some time between then and now: that says what they cost if it is short, or if the answer is plain anyhow)
    const least = seenAt - since, most = t - since, cheap = STORED_PRICE * behind;
    if (behind && (most < cheap || least >= cheap || most - least < 2 * EVERY_MS)) { cost += (least + most) / 2; counted += behind; }
    gl.deleteSync(fence); fence = null; freeAt = 0;
    return false;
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
    /** Is this one of the list whose turn has not come? */
    waits: (p) => byProgram.get(p.program)?.sent === false,
    /** Somebody misses it: it goes now. */
    want(p) { const row = byProgram.get(p.program); if (row && !row.sent) sendNow(row); },
    /**
     * Once in a while. most: so many programs may be with the browser. draws: so many may be drawn (0: the graphics process has
     * something else to do). used(p): three's program p was drawn by the game itself. guess: in the middle of a long task. idle(): runs
     * first when the graphics process has nothing on its way: a question is answered at once then. Returns how many were drawn now.
     */
    step({ most = AT_ONCE, draws: some = DRAWS, used = () => false, guess = false, idle = null } = {}) {
      let asks = 0;
      sent = sent.filter((row) => {
        if (gone(row)) return false;
        if (asks >= ASKS || (asks++, !gl.getProgramParameter(row.program, DONE))) return true;
        row.linked = true; stats.linked++; if (draws) linked.push(row);
        return false;
      });
      let texts = 0;
      const more = () => { while (waiting.length && sent.length < most) { const row = waiting.shift(); if (gone(row)) continue; send(row); texts++; } };
      const next = [];
      const free = some > 0 && (linked.length > 0 || idle !== null) && !busy(guess);
      if (free && !guess) idle?.();
      if (free && linked.length) {
        linked = linked.filter((row) => !gone(row) && !(row.user && used(row.user)));
        next.push(...linked.splice(0, some));
      }
      // (the questions first, while nothing is on its way; the draws last: they are the long work)
      if (next.length) aside(() => {
        for (const row of next) look(row);
        more();
        for (const row of next) {
          row.tried = true;
          if (!draw(row)) { stats.refused++; continue; } // (its first draw is the game's own, and has its turn there)
          row.drawn = true; stats.drawn++;
          if (row.user) onDrawn(row.user);
        }
      }); else more();
      if (next.length || texts) setFence(next.length, texts);
      noteTimes();
      return next.length;
    },
    /** The game itself has drawn so many programs for the first time: the next ones wait for these too. */
    after(drawn) { setFence(drawn); },
    /** Is it one of the list that will still be drawn here? */
    sees: (p) => draws && byProgram.get(p.program)?.tried === false,
    /** Do its texts fit this browser? */
    get fits() { return !over; },
    /** The chip's versions are there from an earlier visit: the draws so far cost nothing. */
    get stored() { return counted >= STORED_READS && cost / counted < STORED_PRICE; },
    /** Programs of the list that are not made yet, and those that the photo waits for. */
    get left() { return waiting.length + sent.length + linked.length; },
    get awaited() { return [waiting, sent, linked].reduce((sum, list) => sum + list.filter((row) => row.awaited).length, 0); },
    /** The game shows in a moment. A draw here would be a stop there: the rest is only linked, and drawn when the scene needs it. */
    shown() { draws = false; linked = []; },
    /** What nobody asked for goes. */
    clear() {
      if (!over) stop('done');
      for (const row of rows) if (row.program && !row.user) { gl.deleteProgram(row.program); for (const shader of row.shaders) gl.deleteShader(shader); byProgram.delete(row.program); row.program = null; }
      sent = sent.filter((row) => row.program); linked = linked.filter((row) => row.program); known.clear();
    },
  };
}

/** three.js keeps its own notes of the chip's state, and sets only what changes. Now it sets the blending and the mask itself, so that both are the same again. */
export function threeAgain({ state }) {
  const none = new Color(0, 0, 0);
  return () => {
    state.buffers.color.reset(); state.buffers.color.setMask(true);
    // (two that have nothing in common: whatever the notes said, the second one is set for real, function and equation)
    state.setBlending(CustomBlending, SubtractEquation, ZeroFactor, ZeroFactor, SubtractEquation, ZeroFactor, ZeroFactor, none, 0);
    state.setBlending(AdditiveBlending, AddEquation);
    state.setBlending(NoBlending);
  };
}

/**
 * main.js, as soon as the renderer is there. `list`: the list of this release or its promise, or nothing. msaa: the samples of the game's own
 * picture at this quality (the list was written with High's). photo: does the city load behind the loading photo? Returns null, or what the shader gate goes on with:
 *   here      a promise: the list is in, or does not come in time. From then on three.js finds the programs that are made
 *   turn()    the first one goes out with the first turn. Another turn between two long pieces of the start: the next ones go
 *   follow(go)  the gate has its programs from now on, and go(guess) runs where the maker's own step ran: it calls step() (createReadyMade)
 */
export function openReadyMade({ renderer, list, msaa, options = new URLSearchParams(location.search), photo = inLoadingPhoto() }) {
  const gl = renderer.getContext();
  // (The shader gate goes on with the list behind the loading photo only. When the city loads behind the start menu, nobody does: three.js then
  // asked a program of the list what it reads before the browser had it, noted "nothing", and the road or a wall was invisible for the whole visit.)
  if (!photo || options.get('photoWork') === '0') return null;
  // (Safari's engine makes one program after the other in its graphics process, and each question waits for all of them)
  if (!list || options.get('programList') === '0' || navigator.vendor?.startsWith('Apple') || !gl.getExtension('KHR_parallel_shader_compile')) return null;
  let maker = null, begun = false, shown = false, open = true, go = (guess) => { maker.step({ guess }); };
  const made = {
    onDrawn: () => {}, stats: { at: null },
    adopt: (p) => maker?.adopt(p),
    waits: (p) => maker?.waits(p) ?? false,
    want(p) { maker?.want(p); },
    sees: (p) => maker?.sees(p) ?? false,
    after(drawn) { maker?.after(drawn); },
    step: (how) => maker?.step(how) ?? 0,
    get fits() { return maker?.fits ?? false; },
    get stored() { return maker?.stored ?? false; },
    get left() { return maker ? maker.left : open ? 1 : 0; },
    get awaited() { return maker ? maker.awaited : open ? 1 : 0; },
    shown() { shown = true; maker?.shown(); },
    turn() {
      if (begun) { if (maker && !shown) go(true); return; }
      begun = true;
      tick();
    },
    follow(run) { go = run; },
    clear() { maker?.clear(); maker = null; open = false; delete globalThis.__fcReadyMade; },
  };
  function tick() { if (shown || !begun || !maker) return; go(false); setTimeout(tick, EVERY_MS); }
  const read = Promise.resolve(list).then((list) => {
    made.stats.at = Math.round(performance.now());
    if (!list || !open || gl.isContextLost()) { open = false; return; }
    const texts = readTexts(list);
    maker = createReadyMade({ gl, msaa, photo: list.photo, stats: made.stats, putBack: threeAgain(renderer), onDrawn: (p) => made.onDrawn(p),
      programs: list.programs.map(([vertex, pixel, first, ...states]) => ({ vertex: texts[vertex], pixel: texts[pixel], first: first || null, states: states.map((i) => list.states[i]) })) });
    globalThis.__fcReadyMade = maker;
    tick();
  }).catch(() => { open = false; }); // (no list: each program is made when the scene asks for it)
  made.here = Promise.race([read, new Promise((go) => { setTimeout(go, LIST_MS); })]);
  return made;
}
