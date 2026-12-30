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
//
// Joined texts (2026-12-29): most of the time of a first draw goes into a pixel text that is new to the chip. So where the list has them
// (load-time/joined-pixels.mjs), up to 12 programs get one pixel text together, and each its own switches. three.js asks with its own texts
// and knows nothing of it: the switches, and a picture for each name that only the others have, are set here once, before it uses the program.
// A chip that refuses such a text says so only when it is asked, and would draw nothing: then the program gets its own two texts after all (apart()).

import { SWITCH } from '../load-time/program-list.mjs';
import { STORED_PRICE, STORED_READS } from './first-draw-pace.mjs';

/** While the page builds the street, so many programs are with the browser at once: work for its linkers until somebody comes by again. */
export const AT_ONCE = 60;
/** So much work for the graphics process is on its way then (ms), at most: enough until somebody comes by again, in a long task too. */
export const AHEAD_MS = 700;
/** Behind the loading photo, when the game draws too: with the browser at once, and on the way (what the page asks may wait for so long).
 *  after: at once when the photo's part is done. It goes soon, and a question in the drive would wait for all that is with the browser then. */
export const BESIDE = { atOnce: 24, after: 8, ahead: 350 };
/** Drawn in one go at most: the page needs some time for each, too. */
export const DRAWS = 40;
/** The game's own questions have a turn this often (ms), when it has some: until then the next draws follow the last ones without a gap. */
export const ASK_EVERY_MS = 300;
/** So many programs that are not on the list may be with the browser meanwhile (link-queue.mjs). */
export const OTHERS = 4;
/** The texts of this browser are others (another chip, another quality) when three.js asked so often and most answers were no. */
export const ENOUGH = 24;
/** So long after the photo (ms) the programs stay that nobody has asked for. */
export const KEEP_MADE_MS = 90000;
/** A question waits so long (ms) for a gap between the pictures that the game sends meanwhile. Then the game sends none until the question had its turn: */
export const HELD_MS = 500;
/** hold(): none for so long (ms), said again as long as the question waits, */
const HOLD_MS = 250;
/** and when that does not help, the question holds the page after so long (ms). */
export const HELD_MOST_MS = 3000;
/** Questions "is it linked?" in one go. */
const ASKS = 24;
/** Linked programs that are asked what they read, in one go: 20 ms on a Mac. */
const READS = 100;
/** Behind the start menu no longer than this in one task (ms): where each question waits a little, a hundred of them held the page for 0.4 s. */
export const READ_MS = 30;
const SIZE = 4, NUMBERS = 4096, TRIANGLES = 4, DONE = 0x91b1, DEPTH = 0x8d00, STENCIL = 0x8d20, DEPTH_STENCIL = 0x821a;
/** While the page builds the street, somebody comes by this often (ms), and between two long pieces of it (turn()). */
export const EVERY_MS = 8;
/** What the graphics process needs (ms): for the first draw of a program with a cost of 1 (load-time/program-list.mjs COST), as a guess (it learns from
 *  them), and to take in the texts of one. */
const DRAW_MS = 34, SEND_MS = 1;
/** It may grow to this. */
const MOST_MS = 160;

/** The kinds of picture that a shader reads: each needs a place of its own, and a picture of its kind there. These places are behind those that
 *  three.js uses (16 at most; each chip has 32), so the little pictures stay there. */
const FIRST_PLACE = 17;
const KINDS = new Map([
  [0x8b5e, 'TEXTURE_2D'], [0x8b5f, 'TEXTURE_3D'], [0x8b60, 'TEXTURE_CUBE_MAP'], [0x8dc1, 'TEXTURE_2D_ARRAY'], // numbers
  [0x8b62, 'TEXTURE_2D'], [0x8dc5, 'TEXTURE_CUBE_MAP'], [0x8dc4, 'TEXTURE_2D_ARRAY'], // compared depths
  [0x8dca, 'TEXTURE_2D'], [0x8dcb, 'TEXTURE_3D'], [0x8dcc, 'TEXTURE_CUBE_MAP'], [0x8dcf, 'TEXTURE_2D_ARRAY'], // whole numbers
  [0x8dd2, 'TEXTURE_2D'], [0x8dd3, 'TEXTURE_3D'], [0x8dd4, 'TEXTURE_CUBE_MAP'], [0x8dd7, 'TEXTURE_2D_ARRAY'], // and those without a sign
].map(([type, target], i) => [type, { target, unit: FIRST_PLACE + i }]));
/** What the first draw of a program costs when the chip knows both of its texts. */
const AGAIN = 0.01;
/** A program before its way. */
const FRESH = { program: null, sent: false, linked: false, tried: false, drawn: false, missed: false, user: null, given: false, reads: null, set: false, begin: null };

/**
 * `programs`: [{ vertex, pixel, first, states, cost, made }], texts and states in full; the loading photo waits for the first `photo` of them.
 * made: { vertex, pixel, on }, the texts that the browser gets in place of its own, and the switches (bit n: fcOn<n> is on).
 * refused(why): this chip does not take a joined text (told once). msaa: the samples of the game's own picture here. putBack(): three.js sets the blending and the color mask of the chip again, as it has them in its own notes,
 * and notes that no program is in use.
 */
export function createReadyMade({ gl, programs, photo = programs.length, msaa = 4, onDrawn = () => {}, putBack = () => {}, sends = () => 0, hold = () => {}, hurry = () => false, refused = () => {}, stats = {}, now = () => performance.now() }) {
  const rows = programs.map((p, i) => ({ cost: 1, ...p, awaited: i < photo, shaders: [], ...FRESH }));
  const known = new Map(); // vertex text -> pixel text -> the row
  for (const row of rows) (known.get(row.vertex) ?? known.set(row.vertex, new Map()).get(row.vertex)).set(row.pixel, row);
  // (their way: waiting for the browser, sent to it, linked, read: ready to be drawn)
  let waiting = rows.slice(), sent = [], linked = [], ready = [], over = false, draws = true;
  const boxes = new Map();
  Object.assign(stats, { listed: rows.length, photo: Math.min(photo, rows.length), sent: 0, linked: 0, drawn: 0, met: 0, early: 0, wanted: 0, again: 0, other: 0, refused: 0, joined: rows.filter((row) => row.made).length, apart: 0, why: null, over: null, photoLinked: null, photoDrawn: null, went: [] });
  const byProgram = new Map();

  /** The browser's program with its texts. It has nothing to do for it yet. */
  function prepare(row) {
    row.program = gl.createProgram();
    giveTexts(row);
    if (row.first) gl.bindAttribLocation(row.program, 0, row.first);
    byProgram.set(row.program, row);
    row.begin = () => begin(row);
  }
  function giveTexts(row) {
    const { vertex, pixel } = row.made ?? row;
    for (const [kind, text] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, pixel]]) {
      const shader = gl.createShader(kind);
      gl.shaderSource(shader, text); gl.attachShader(row.program, shader);
      row.shaders.push(shader);
    }
  }
  /** Its joined text is refused here. It goes to the browser again with its own two, the same program for whoever has it already. */
  function apart(row) {
    if (stats.apart++ === 0) refused(stats.why = String(row.shaders.map((shader) => gl.getShaderInfoLog(shader)).filter(Boolean).join(' ') || gl.getProgramInfoLog(row.program) || 'no reason given').slice(0, 300));
    for (const shader of row.shaders.splice(0)) { gl.detachShader(row.program, shader); gl.deleteShader(shader); }
    [sent, linked, ready] = [sent, linked, ready].map((list) => list.filter((r) => r !== row));
    row.made = row.reads = null; row.cost = 1;
    giveTexts(row); send(row);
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

  const pictures = new Set(); // the kinds of a shader's picture whose place has the smallest one
  function pictureFor(type, { target, unit }) {
    if (pictures.has(type)) return;
    pictures.add(type);
    const t = gl[target], shadow = [0x8b62, 0x8dc5, 0x8dc4].includes(type), before = gl.getParameter(gl.ACTIVE_TEXTURE);
    const [inside, format, kind] = shadow ? [gl.DEPTH_COMPONENT24, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT]
      : type >= 0x8dd2 ? [gl.R32UI, gl.RED_INTEGER, gl.UNSIGNED_INT] : type >= 0x8dca ? [gl.R32I, gl.RED_INTEGER, gl.INT] : [gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE];
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(t, gl.createTexture());
    if (target === 'TEXTURE_3D' || target === 'TEXTURE_2D_ARRAY') gl.texImage3D(t, 0, inside, 1, 1, 1, 0, format, kind, null);
    else for (let i = 0; i < (target === 'TEXTURE_CUBE_MAP' ? 6 : 1); i++) gl.texImage2D(target === 'TEXTURE_CUBE_MAP' ? gl.TEXTURE_CUBE_MAP_POSITIVE_X + i : t, 0, inside, 1, 1, 0, format, kind, null);
    gl.texParameteri(t, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(t, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    if (shadow) gl.texParameteri(t, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
    gl.activeTexture(before);
  }

  /** What a linked program reads. The browser keeps the answers: three.js gets them at once, too. (Nothing yet: it is on its way again, apart().) */
  function look(row) {
    const { program, made } = row;
    row.reads = [];
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) { if (made && !gl.isContextLost()) apart(row); return; }
    for (let i = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS) - 1; i >= 0; i--) {
      const { name, type, size } = gl.getActiveUniform(program, i), kind = KINDS.get(type), switches = made && name.startsWith(SWITCH);
      if (kind || switches) row.reads.push([gl.getUniformLocation(program, name), kind ? new Array(size).fill(kind.unit) : [made.on >> name.slice(SWITCH.length) & 1], type, kind]);
    }
  }
  /** Once, before anybody draws with it: each picture that it reads is one of the little ones, and its switches stand. three.js then sets what it knows. */
  function setUp(row) {
    row.set = true;
    gl.useProgram(row.program);
    for (const [place, numbers, type, kind] of row.reads) { if (kind) pictureFor(type, kind); gl.uniform1iv(place, numbers); }
  }
  /** three.js uses it for the first time (load-time/three-thrift.mjs): a joined one has to be set up. The program in use stays the same. */
  function begin(row) {
    if (!row.made || row.set) return;
    if (!row.sent) sendNow(row);
    if (!row.reads) look(row);
    if (!row.made) return; // (three.js waits for its own texts now, as for those of any other program)
    const was = gl.getParameter(gl.CURRENT_PROGRAM);
    setUp(row);
    gl.useProgram(was && !gl.getProgramParameter(was, gl.DELETE_STATUS) ? was : null); // (three may have let that one go since)
  }
  /** Draws it once in each of its states. Nothing is asked here: the answer would wait for the draws before it. False: this chip has no such picture. */
  function draw(row) {
    const { program } = row;
    if (!row.boxes.some(Boolean)) return false;
    if (!row.set) setUp(row);
    gl.useProgram(program);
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

  let numbers = null;
  /** What is changed for these draws is then as it was before. */
  function aside(run) {
    // (what the browser itself knows. It would have to ask the graphics process for the blending and the color mask: putBack())
    const ask = (name) => gl.getParameter(gl[name]);
    const layout = ask('VERTEX_ARRAY_BINDING'), array = ask('ARRAY_BUFFER_BINDING'), draws = ask('DRAW_FRAMEBUFFER_BINDING'), reads = ask('READ_FRAMEBUFFER_BINDING');
    const box = ask('RENDERBUFFER_BINDING'), on = ['SAMPLE_ALPHA_TO_COVERAGE', 'SCISSOR_TEST'].map((name) => [gl[name], gl.isEnabled(gl[name])]);
    try {
      gl.disable(gl.SCISSOR_TEST);
      if (!numbers) { gl.bindBuffer(gl.ARRAY_BUFFER, numbers = gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, NUMBERS, gl.STATIC_DRAW); }
      gl.bindBuffer(gl.ARRAY_BUFFER, numbers);
      run();
    } finally {
      gl.bindVertexArray(layout); gl.bindBuffer(gl.ARRAY_BUFFER, array); gl.bindRenderbuffer(gl.RENDERBUFFER, box);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, draws); gl.bindFramebuffer(gl.READ_FRAMEBUFFER, reads);
      for (const [what, was] of on) if (was) gl.enable(what); else gl.disable(what);
      gl.useProgram(null); // (not the one of before: three may have let it go since, and sets the next one itself: putBack())
      putBack();
    }
  }

  // What is on its way to the graphics process, the oldest first: [{ sign, at, drawn, cost, texts }]. A fence behind it says when it is done, but
  // that answer only changes from one task of the page to the next, and building the street has tasks of a second and more: inside one
  // of them a guess has to do.
  let way = [], askedAt = 0, seen = 0; // (seen: somebody saw then that the oldest one was not done)
  let begun = [0, 0]; // (the oldest one is in work since then: not before the first, not after the second)
  let price = DRAW_MS, learned = [DRAW_MS * 4, 4], spent = 0, counted = 0; // (what a draw with a cost of 1 needs: learned from the last ones, [ms, costs])
  const costs = (list) => list.reduce((sum, { cost }) => sum + cost, 0);
  function setFence(drawn, cost, texts = 0) {
    way.push({ sign: gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0), at: now(), drawn, cost, texts, sends: sends() }); gl.flush();
  }
  // The game sends pictures there too, and a question waits for these like for everything else: 0.15 s of the page after a few large ones. So when
  // some have gone out since the last fence that is back, a fence of its own goes behind them, and the question waits for that one, not the page.
  // (hurry(): somebody waits for the game behind the photo. Then the page may stand still, and the graphics process may not rest: at the Ferry
  // Building that was a second.)
  let told = 0, behind = null, since = 0; // (told: so many had gone out before the last fence that is back)
  function nothingElse() {
    const t = now(), all = sends();
    if (behind && (gl.isContextLost() || gl.getSyncParameter(behind.sign, gl.SYNC_STATUS) === gl.SIGNALED)) { gl.deleteSync(behind.sign); told = Math.max(told, behind.sends); behind = null; }
    const held = since ? t - since : 0;
    if (told === all || hurry() || held > HELD_MOST_MS) { if (held > HELD_MS) hold(0); since = 0; return true; }
    since ||= t;
    // (they come one behind the other. The graphics process goes on with what it has meanwhile, so this costs it next to nothing)
    if (held > HELD_MS) { hold(HOLD_MS); if (behind && behind.sends < all) { gl.deleteSync(behind.sign); behind = null; } }
    if (!behind) { behind = { sign: gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0), sends: all }; gl.flush(); }
    return false;
  }
  /** Is there a question at all? (The time that the last one waited does not count for the next.) */
  function isDue(asks) { const due = (draws && linked.length > 0) || asks(); if (!due) since = 0; return due; }
  /** So many of the oldest ones are done, since some time between `from` and `to`. */
  function done(many, from, to) {
    const its = way.splice(0, many); told = Math.max(told, its.at(-1).sends);
    const drawn = its.reduce((n, w) => n + w.drawn, 0), cost = costs(its), { at } = its[0];
    const least = Math.max(0, from - Math.max(begun[1], at)), most = Math.max(0, to - Math.max(begun[0], at)), known = most - least < 2 * EVERY_MS;
    for (const { sign } of its) gl.deleteSync(sign);
    begun = [from, to];
    if (!drawn) return;
    const ms = known ? (least + most) / 2 : Math.min(most, Math.max(least, price * cost)), fades = 0.9 ** cost, cheap = STORED_PRICE * drawn;
    learned = [learned[0] * fades + ms, learned[1] * fades + cost];
    price = Math.min(MOST_MS, Math.max(1, learned[0] / learned[1]));
    // (are the versions stored from an earlier visit? That is plain if the time was short, or long enough, or known well)
    if (most < cheap || least >= cheap || known) { spent += (least + most) / 2; counted += drawn; }
  }
  function lookAtFences(guess) {
    const t = now(), open = way.findIndex(({ sign }) => !gl.isContextLost() && gl.getSyncParameter(sign, gl.SYNC_STATUS) !== gl.SIGNALED), many = open < 0 ? way.length : open;
    if (many) done(many, Math.min(t, Math.max(seen, way[0].at)), t);
    if (!guess) seen = t;
  }
  /** So much work is on its way (ms), as far as one can tell. */
  function onItsWay(guess) {
    if (!way.length) return 0;
    const [first, ...others] = way.map((w) => w.cost * price + w.texts * SEND_MS), since = now() - Math.max(begun[1], way[0].at), rest = others.reduce((ms, w) => ms + w, 0);
    return guess ? Math.max(0, first + rest - since) : Math.max(0, first - since) + rest;
  }
  /** All that is linked is asked what it reads, while nothing is on its way. (If the guess was wrong, the first answer waits, and tells when it was done.)
   *  False: the page needs a pause first, and nothing goes out before the others had their turn. */
  let asking = 0; // (so long have the questions held the page since the last task of its own, ms)
  function readLinked(guess) {
    const from = now(), due = linked.splice(0, READS), lasts = () => asking + now() - from;
    if (!guess) asking = 0;
    while (due.length && (hurry() || lasts() < READ_MS)) {
      const row = due.shift();
      look(row);
      if (row.reads) { row.boxes = row.states.map((state) => boxOf(state.into)); ready.push(row); }
      if (way.length) { const t = now(); done(way.length, t - from > 1 ? t : Math.min(t, Math.max(seen, way[0].at)), t); }
    }
    asking = lasts();
    linked.unshift(...due);
    return !due.length;
  }
  /** The next ones, for about so long (ms), one at least: what somebody misses first, then what the photo waits for. */
  function drawSome(ms) {
    const turn = (row) => (row.missed ? 0 : row.awaited ? 1 : 2), rows = new Set(), drawn = [];
    let room = ms / price;
    for (const row of [0, 1, 2].flatMap((t) => ready.filter((row) => turn(row) === t))) { if (rows.size && (room < row.cost / 2 || rows.size === DRAWS)) break; rows.add(row); room -= row.cost; }
    ready = ready.filter((row) => !rows.has(row));
    for (const row of rows) {
      row.tried = true;
      if (!draw(row)) { stats.refused++; continue; } // (its first draw is the game's own, and has its turn there)
      row.drawn = true; stats.drawn++; drawn.push(row);
      if (row.user) onDrawn(row.user);
    }
    return drawn;
  }
  const toMake = () => (draws ? [waiting, sent, linked, ready] : [waiting, sent]).flat();
  const gone = (row) => row.user !== null && row.user.program === undefined; // (three let it go with its last material)
  // (what three has got from here already is made in any case)
  function stop(why) { over = true; stats.over = why; const left = waiting; waiting = []; for (const row of left) if (row.user && !gone(row)) send(row); }
  return {
    stats,
    /** three.js makes a program with these texts: this one, or undefined. `first`: the name that it binds to place 0. */
    take(vertex, pixel, first) {
      let row = known.get(vertex)?.get(pixel);
      if (!row || row.first !== (first ?? null)) {
        if (++stats.other >= ENOUGH && stats.other > 2 * stats.met && !over) stop('other texts');
        return undefined;
      }
      // (another program with these texts: the chip knows them by now, and three makes it itself. But of a joined one it does not know three's own texts, so the next one
      // has the joined ones, too)
      if (row.out) { stats.again++; return undefined; }
      if (row.given) { row = { ...row, ...FRESH, shaders: [], awaited: false, cost: AGAIN }; rows.push(row); if (!over) waiting.unshift(row); stats.again++; }
      else if (!row.made) known.get(vertex).set(pixel, { first: row.first, out: true });
      row.given = true; stats.met++;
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
      let polls = 0, texts = 0, drawn = [];
      sent = sent.filter((row) => {
        if (gone(row)) return false;
        if (polls >= ASKS || (polls++, !gl.getProgramParameter(row.program, DONE))) return true;
        row.linked = true; stats.linked++; linked.push(row);
        return false;
      });
      const more = () => { while (waiting.length && sent.length < most) { const row = waiting.shift(); if (gone(row)) continue; send(row); texts++; } };
      const still = (row) => !gone(row) && !(row.user && used(row.user));
      lookAtFences(guess);
      // (a guess knows nothing of the pictures that the game has sent since the last fence: only who waits for the game behind the photo asks behind them)
      const quiet = guess ? onItsWay(true) === 0 && (told === sends() || hurry()) : way.length === 0 && (!isDue(asks) || nothingElse());
      if (ahead > 0 && quiet && !guess) { idle?.(); askedAt = now(); }
      linked = linked.filter(still); ready = ready.filter(still);
      const waits = !guess && idle !== null && now() - askedAt > ASK_EVERY_MS && asks(), room = waits ? 0 : ahead - onItsWay(guess), reads = draws && quiet && linked.length > 0;
      let paused = false;
      if (draws && ahead > 0 && (reads || (ready.length && (quiet || room > price / 2)))) aside(() => {
        // (the questions first, while nothing is on its way; the draws last: they are the long work)
        if (reads && !readLinked(guess)) { paused = true; return; }
        more();
        drawn = drawSome(room);
      });
      if (!paused) more();
      if (drawn.length || texts) setFence(drawn.length, costs(drawn), texts);
      noteTimes();
      return drawn.length;
    },
    /** The game itself has drawn so many programs for the first time: the next ones wait for these too. */
    after(drawn) { setFence(drawn, drawn); },
    /** Is it one of the list that will still be drawn here? */
    sees: (p) => draws && byProgram.get(p.program)?.tried === false,
    /** Do its texts fit this browser? */
    get fits() { return !over; },
    /** The chip's versions are there from an earlier visit: the draws so far cost nothing. */
    get stored() { return counted >= STORED_READS && spent / counted < STORED_PRICE; },
    /** The game goes on with what the first page began: its own onDrawn() and putBack() from now on. */
    goOn(how) {
      ({ onDrawn, putBack, sends = sends, hold = hold, hurry = hurry, refused = refused } = how);
      stats.before = [stats.sent, stats.linked, stats.drawn];
      if (stats.apart) refused(stats.why);
    },
    /** Programs of the list that are not made yet, and those that the photo waits for. (While nothing is drawn here, one is made when it is linked.) */
    get left() { return toMake().length; },
    get awaited() { return toMake().filter((row) => row.awaited).length; },
    /** The graphics process is busy for so long (s), as far as one can tell: [with those that the photo waits for in any case, with all of the list]. null: this
     *  browser's texts are others (load-time/bar.js). */
    get secondsLeft() {
      if (over) return null;
      const way = onItsWay(true), left = toMake();
      return [left.filter((row) => row.awaited), left].map((list) => (costs(list) * price + way) / 1000);
    },
    /** The game shows in a moment, or it does already. A draw here would be a stop there: the rest is only linked, and drawn when the scene needs it.
     *  False: something else has come that the photo waits for, and the work goes on. */
    rests(on) { draws = !on; },
    /** What nobody asked for goes. */
    clear() {
      if (!over) stop('done');
      for (const row of rows) if (row.program && !row.user) { gl.deleteProgram(row.program); for (const shader of row.shaders) gl.deleteShader(shader); byProgram.delete(row.program); row.program = null; }
      [sent, linked, ready] = [sent, linked, ready].map((list) => list.filter((row) => row.program)); known.clear();
      // (three's programs keep their rows, for begin(): not the texts, 60 MB. Only a joined one that nobody has asked anything yet may need its own)
      for (const row of rows) { if (!row.made || row.reads || !row.user) row.vertex = row.pixel = null; if (row.made) row.made = { on: row.made.on }; }
    },
  };
}
