// Does the game show itself only when it is ready? Pass or fail, on a built site. (The owner, 2026-12-24: only the loading
// poster while the game is not ready, and no cars that bounce when it shows.)
//
//   node scripts/qa/waterfront/reveal.mjs <built site> [out folder]
//
// It starts the opening race as a visitor does, then a race in another part of the city, then jumps to a third place on the
// map, and records every frame. The rules, each time the game comes out from behind the picture:
//   alone   while the picture is in front, nothing of the game stands above it
//   drawn   when the picture starts to go, every race car within 60 m in front of the camera is drawn, and stays drawn
//   still   from then until Go no car moves: at most 1 mm and .05 degrees from one frame to the next
//   count   the countdown's first digit comes when the picture is gone, not before
//   wait    the game waits behind the picture for 40 s at most (waterfront/menu-starts/curtain.mjs) and one long frame, or LIMIT_S
//   black   no dark screen at any time; when the picture comes back, the old place stands under it until it is opaque; after
//           that no second goes by in which the game's frames draw nothing (one long frame belongs to `smooth`)
//   missing from the moment the picture starts to go, for LATE_S, every building, street, tree and other still thing in the
//           view is drawn, the landmarks too: none waits for its graphics program or its picture, and none goes away for a
//           moment because a better version of it came
//   late    no building, street, tree or other still thing comes into that view later (start-view.mjs says what counts)
//   whole   no part of the game says that it is missing or failed, people walk in the street, and when the picture starts to
//           go, nothing of the near street, the landmarks in view and the trees on their hills is still to come
//   soon    the picture goes SOON_S after the press at the latest (without SOON_S the time is only printed)
//   smooth  no frame of the first 10 s after the picture takes longer than SMOOTH_S (without it the longest is only printed)
// The last two are limits for a real computer. A quick Mac at 12 Mbit/s: SOON_S=10 and SMOOTH_S=.1, and with COLD=1 (a first
// visit) SOON_S=15 and SMOOTH_S=.5.
//
// Environment:
//   DRAW=0      leave out the drawing itself: much faster without a graphics chip, and everything else runs
//   LINE=12     the speed of the download line, Mbit/s
//   GPU="..."   play the quality of this graphics chip ("Apple M5 Max")
//   LIMIT_S=80  more time behind the picture, for a slow computer
//   COURSE=id   the second race (wharf; 0: none), or some, one after the other: castro,hills     JUMP=0  no jump
//   VIEW=castro a street chosen in the menu, which opens by its address, and nothing else. Some: castro,marina
//   START=fillmore  the opening race at this place (waterfront/sticky/opening-starts.mjs), and nothing else. Some: fillmore,market
//   MENU=1      with START: the page opens by its address, nobody presses Play, and the menu comes when the picture goes
//   VISITS=2    the opening race once more at the end, with the files that the browser has stored
//   COLD=1      a computer that has never drawn the game: each run makes every shader program new
//   FIRST_MS=54 the same on a computer without a graphics chip, whose programs cost nothing: it plays a Mac's graphics process.
//               Four programs at a time are linked, LINK_MS each, beside everything else. The first draw of each one then holds
//               that process for FIRST_MS, and a question that it has to answer stops the page until then
//   LINK_MS=mac with FIRST_MS: the prices that Chrome had on an M5 Max on 2026-12-25, two programs at a time. They hang on what is
//               new in the texts of a program; one whose texts are known already costs next to nothing
//   LATE_S=12   when the view is looked at again     CHANNEL=chrome  the installed browser     SIZE=960x600
//   RIDE_M=900  a drive instead of the looks at the start view: the race's test driver drives this far (900 m: about the first
//               30 s after the picture), and the rules are:
//                 ride    nothing that somebody would miss is left out of the picture for longer than 0.1 s, and within 60 m
//                         nothing comes into it at a place that was in the picture before (start-view.mjs)
//                 fresh   at most FRESH graphics programs are drawn for the first time once the car drives (with FIRST_MS); those
//                         of the way ahead are made in the race's 3-2-1 count (waterfront/air-perf/first-stretch.mjs)
//                 smooth  no frame takes longer than SMOOTH_S (without it the longest is only printed)
//   PROFILE=1   with RIDE_M: what the page works on from its first frame to the end of the drive (profile.json: { k: SLOW, ride: {
//               profile: Chrome's CPU profile, t: the page's clock when it ended and when the picture went } })
//   SLOW=3.5    the page's clock runs this many times slower: the start and the drive of a computer that is so many times faster
//               than this one (slow-clock.mjs). All times above and in the report are then the page's own
//   SHOTS=1     a picture of each start as it shows, and of the poster before it
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { chromium } from '@playwright/test';
import { serveDir } from '../../serve-waterfront.mjs';
import { createLine } from './line.mjs';
import { slowClock } from './slow-clock.mjs';
import { installStartView } from './start-view.mjs';
import { CURTAIN } from '../../../waterfront/menu-starts/curtain.mjs';

const MOVE_M = .001, TURN_RAD = .05 * Math.PI / 180, NEAR_M = 60, LIMIT_S = Number(process.env.LIMIT_S ?? CURTAIN.mostMs / 1000);
const SOON_S = Number(process.env.SOON_S ?? Infinity), SMOOTH_S = Number(process.env.SMOOTH_S ?? Infinity);
/** The page's clock is so many times slower than the real one. */
const SLOW = Number(process.env.SLOW ?? 1);
/** The drive after the start, and how many graphics programs may still be new in it. */
const RIDE_M = Number(process.env.RIDE_M ?? 0), FRESH = Number(process.env.FRESH ?? 8), RIDE_AT_MOST_MS = 240000;
/** The picture fades in this long when it comes back (style.css photo-in), and a car that nobody drives stands this long after a jump. */
const FADE_IN_MS = 250, STAND_MS = 2000, SMOOTH_FOR_MS = 10000;
/** The jump on the map: Alamo Square, on its hill more than two miles from the race at the wharf. */
const JUMP = { x: -3602, z: 2120 };
/** The game stands still when its frames draw nothing for this long together. (One frame that takes long is for the rule `smooth`.) */
const FROZEN_MS = 1000;
/** So many parts of the game are named in the report: those that the picture waited for last. */
const HELD = 12;
/** What a whole game says too: words of the browser on a test computer, and what is known about the street data. */
const NOISE = /GL Driver Message|KHR_parallel_shader_compile|AudioContext was not allowed|ERR_(TUNNEL|PROXY|CONNECTION|INTERNET|NAME)|signal approaches have no safe/;

/**
 * The rules over the frames of one start: [{ t, front ('on' | 'out' | null: the picture stands in front, goes, is away), covered, phase, digit,
 * again (the picture came back), dark (a dark screen), game (the page shows the street), draws (since the last frame),
 * built (the first frame is drawn), cars: { id: [x, y, z, heading, pitch, roll] }, race: [[key, meters in front of the camera, drawn]],
 * lacks: [the parts that are still to come (../../../waterfront/city.js nearParts)] }].
 * `race` false: a jump, nothing counts. `pressed`: when the start was asked for, ms on the frames' clock. Returns
 * { rule: null (it holds) or what broke it }.
 */
export function judge(frames, { race = true, pressed = frames[0]?.t ?? 0, soonS = Infinity, smoothS = Infinity, smoothMs = SMOOTH_FOR_MS } = {}) {
  const at = frames.findIndex((f, i) => f.front !== 'on' && frames[i - 1]?.front === 'on');
  if (at < 0) return { shown: 'the picture never went away' };
  const go = race ? frames.findIndex((f, i) => i > at && f.phase === 'racing') : frames.findIndex((f) => f.t > frames[at].t + STAND_MS), end = go < 0 ? frames.length : go;
  const out = { alone: null, drawn: null, still: null, count: null, wait: null, black: null, whole: null }, lost = frames[at].lacks ?? [];
  if (lost.length) out.whole = `${lost.join(' and ')} still to come when the picture began to go`;
  const back = frames.findIndex((f) => f.front === 'on');
  for (const [i, f] of frames.entries()) {
    if (f.dark) out.black ??= 'a dark screen stood in front of the game';
    else if (f.front !== 'on' && f.built && !f.game) out.black ??= 'neither the picture nor the street was on the screen';
    // (the draws of the first frame are those of the frame before it)
    else if (f.front === 'on' && f.again && i > back && f.t - frames[back].t < FADE_IN_MS && (!f.game || f.draws)) out.black ??= f.draws ? 'the new place showed while the picture came in' : 'the old place was gone before the picture stood';
  }
  if (frames.slice(0, at).some((f) => f.covered === false)) out.alone = 'something of the game stood above the picture';
  const seen = new Set();
  for (const f of frames.slice(at)) for (const [key, d, drawn] of f.race) {
    if (d === null || d > NEAR_M) continue;
    if (drawn) seen.add(key);
    else out.drawn ??= `${key}, ${d} m in front, ${seen.has(key) ? 'was drawn and went away' : 'is not drawn'} ${((f.t - frames[at].t) / 1000).toFixed(1)} s after the picture began to go`;
  }
  let most = [0, 0];
  for (let i = at + 1; i < end; i++) for (const [id, p] of Object.entries(frames[i].cars)) {
    const q = frames[i - 1].cars[id];
    if (!q) continue;
    const move = Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]), turn = Math.max(...[3, 4, 5].map((k) => Math.abs(p[k] - q[k])));
    most = [Math.max(most[0], move), Math.max(most[1], turn)];
    if (move > MOVE_M || turn > TURN_RAD) out.still ??= `${id} moved ${(move * 1000).toFixed(1)} mm and ${(turn * 180 / Math.PI).toFixed(2)} degrees in one frame, ${((frames[i].t - frames[at].t) / 1000).toFixed(1)} s after the picture began to go`;
  }
  const digit = frames.findIndex((f, i) => i >= at - 1 && f.digit), first = frames.slice(0, at).find((f) => f.digit);
  if (race && (first || digit < 0 || frames[digit].front)) out.count = digit < 0 ? 'no digit came' : `"${(first ?? frames[digit]).digit}" stood while the picture was still there`;
  if (!race) delete out.count;
  const built = frames.find((f) => f.built && f.front === 'on'), longest = Math.max(...frames.slice(1).map((f, i) => f.t - frames[i].t));
  const waited = built ? frames[at].t - built.t : 0;
  if (waited > LIMIT_S * 1000 + 1500 + longest) out.wait = `${(waited / 1000).toFixed(1)} s`;
  const until = {}; // (until when each part of the game was missing: s after the first frame; the last ones say what the picture waited for)
  for (const f of frames.slice(0, at)) for (const part of f.lacks ?? []) until[part] = +((f.t - built.t) / 1000).toFixed(1);
  const held = Object.fromEntries(Object.entries(until).sort((a, b) => b[1] - a[1]).slice(0, HELD));
  const shownS = (frames[at].t - pressed) / 1000;
  let long = [0, 0], none = 0;
  for (let i = at + 1; i < frames.length && frames[i].t < frames[at].t + smoothMs; i++) {
    const ms = frames[i].t - frames[i - 1].t - (frames[i - 1].own ?? 0);
    if (ms > long[0]) long = [ms, frames[i - 1].t - frames[at].t];
    none = frames[i].draws ? 0 : none + ms;
    if (none > FROZEN_MS) out.black ??= `no new picture for a second, ${((frames[i].t - none - frames[at].t) / 1000).toFixed(1)} s after the picture began to go`;
  }
  out.soon = shownS > soonS ? `${shownS.toFixed(1)} s after the press` : null;
  out.smooth = long[0] > smoothS * 1000 ? `a frame of ${Math.round(long[0])} ms, ${(long[1] / 1000).toFixed(1)} s after the picture began to go` : null;
  return { ...out, info: { shownS: +shownS.toFixed(1), longestMs: Math.round(long[0]), waitedS: +(waited / 1000).toFixed(1), held, digitAfterS: digit < 0 ? null : +((frames[digit].t - frames[at].t) / 1000).toFixed(2), mostMm: +(most[0] * 1000).toFixed(2), mostDeg: +(most[1] * 180 / Math.PI).toFixed(3), cars: seen.size } };
}

/** In the page: one record a frame. */
function record({ gpu, draw, limit, cold, firstMs, linkMs, watchMs, rideM }) {
  // (a page with a place in its address starts by itself)
  const chosen = /[?&](view|start)=/.test(location.search);
  let pressed = chosen;
  window.__pressedAt = 0;
  addEventListener('click', (e) => { if (e.target?.closest?.('#early-race')) { pressed = true; window.__pressedAt = performance.now(); } }, true);
  if (cold) {
    // (a branch that is never taken, with a number of its own: neither the browser nor the graphics driver knows the program)
    const { createShader, shaderSource } = WebGL2RenderingContext.prototype, vertex = new WeakSet(), n = 10000 + Math.floor(Math.random() * 9e6);
    WebGL2RenderingContext.prototype.createShader = function (type) {
      const shader = createShader.call(this, type);
      if (type === this.VERTEX_SHADER) vertex.add(shader);
      return shader;
    };
    WebGL2RenderingContext.prototype.shaderSource = function (shader, text) {
      const never = vertex.has(shader) ? ` if (gl_VertexID == -${n}) { gl_Position = vec4(0.); return; }` : ` if (gl_FragCoord.x < -${n}.) return;`;
      shaderSource.call(this, shader, text.startsWith('#version 300 es') ? text.replace(/void\s+main\s*\(\s*(void)?\s*\)\s*\{/, (main) => main + never) : text);
    };
  }
  if (firstMs) {
    const P = WebGL2RenderingContext.prototype, name = 'KHR_parallel_shader_compile', DONE = 0x91b1, now = () => performance.now();
    const { getExtension, getSupportedExtensions, getProgramParameter, linkProgram, useProgram, fenceSync, getSyncParameter, readPixels, getError, shaderSource, attachShader } = P;
    const mac = linkMs === 'mac', textOf = new WeakMap(), partsOf = new WeakMap(), vertexTexts = new Map(), pixelTexts = new Map(), pairs = new Set(), price = new WeakMap();
    if (mac) {
      P.shaderSource = function (shader, text) { textOf.set(shader, text); return shaderSource.call(this, shader, text); };
      P.attachShader = function (p, shader) { partsOf.set(p, [...(partsOf.get(p) ?? []), textOf.get(shader)]); return attachShader.call(this, p, shader); };
    }
    /** What this program costs that Mac, ms: { link, first }. */
    const priceOf = (p) => {
      if (!mac) return { link: linkMs, first: firstMs };
      const [vertex, pixel] = partsOf.get(p) ?? ['', ''], newVertex = !vertexTexts.has(vertex), newPixel = !pixelTexts.has(pixel);
      if (newVertex) vertexTexts.set(vertex, vertexTexts.size);
      if (newPixel) pixelTexts.set(pixel, pixelTexts.size);
      const pair = `${vertexTexts.get(vertex)}|${pixelTexts.get(pixel)}`;
      if (pairs.has(pair)) return { link: 10, first: .3 };
      pairs.add(pair);
      if (/SHADER_TYPE Mesh(Depth|Distance)/.test(pixel)) return { link: 40, first: 10.6 };
      if (!pixel.includes('RE_IndirectSpecular')) return { link: 39, first: 15 };
      const loop = pixel.includes('int lamp'); // (the lamps in a loop: waterfront/look/lamp-loop.mjs)
      return { link: 10 + (newPixel ? loop ? 90 : 115 : 0) + (newVertex ? 34 : 0), first: (newPixel ? loop ? 30.5 : 42.5 : .3) + (newVertex ? 8.6 : 0) };
    };
    const workers = mac ? [0, 0] : [0, 0, 0, 0], linked = new WeakMap(), known = new WeakSet(), used = new WeakSet(), marks = new WeakMap();
    let busy = 0, current = null; // (the graphics process works until then; the program in use)
    const stop = (until) => { while (now() < until); };
    P.getSupportedExtensions = function () { return [...getSupportedExtensions.call(this), name]; };
    P.getExtension = function (n) { return n === name ? { COMPLETION_STATUS_KHR: DONE } : getExtension.call(this, n); };
    P.linkProgram = function (p) {
      const k = workers.indexOf(Math.min(...workers));
      price.set(p, priceOf(p));
      workers[k] = Math.max(now(), workers[k]) + price.get(p).link; linked.set(p, workers[k]);
      return linkProgram.call(this, p);
    };
    P.getProgramParameter = function (p, what) {
      if (what === DONE) return now() >= (linked.get(p) ?? 0);
      if (!known.has(p)) { known.add(p); stop(Math.max(busy, linked.get(p) ?? 0)); }
      return getProgramParameter.call(this, p, what);
    };
    P.useProgram = function (p) { current = p; return useProgram.call(this, p); };
    P.fenceSync = function (...a) { const s = fenceSync.apply(this, a); if (s) marks.set(s, busy); return s; };
    P.getSyncParameter = function (s, what) { return what === this.SYNC_STATUS && marks.has(s) ? (now() >= marks.get(s) ? this.SIGNALED : this.UNSIGNALED) : getSyncParameter.call(this, s, what); };
    P.readPixels = function (...a) { stop(busy); return readPixels.apply(this, a); };
    P.getError = function () { stop(busy); return getError.call(this); };
    window.__firstDraw = () => {
      if (!current || used.has(current)) return;
      used.add(current);
      busy = Math.max(now(), busy, linked.get(current) ?? 0) + (price.get(current)?.first ?? firstMs);
      (window.__firsts ??= []).push(now()); (window.__firstNames ??= []).push(window.__startView.drawing); (window.__firstPrograms ??= []).push(current);
    };
  }
  // (an option in the address would switch the early start off, so the game is told its test options only after the press)
  const { get, has } = URLSearchParams.prototype;
  URLSearchParams.prototype.get = function (k) { return k === 'gpu' && gpu ? gpu : k === 'readyHold' ? 'player' : k === 'photoLimit' ? limit : (k === 'perf' || (k === 'opening' && !chosen)) && pressed ? '1' : get.call(this, k); };
  URLSearchParams.prototype.has = function (k) { return k === 'perf' && pressed ? true : has.call(this, k); };
  let draws = 0;
  const count = (on, k) => { const real = on[k]; on[k] = function (...a) { draws++; window.__firstDraw?.(); window.__startView.drew(); if (draw || window.__drawNow) real.apply(this, a); }; };
  for (const k of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced', 'drawRangeElements']) count(WebGL2RenderingContext.prototype, k);
  // (many shapes in one draw: the parked cars, the small parts of the house fronts)
  const extension = WebGL2RenderingContext.prototype.getExtension, counted = new WeakSet();
  WebGL2RenderingContext.prototype.getExtension = function (name) {
    const it = extension.call(this, name);
    if (it && /multi_draw/i.test(name) && !counted.has(it)) { counted.add(it); for (const k in it) if (/^multiDraw/.test(k) && typeof it[k] === 'function') count(it, k); }
    return it;
  };
  const frames = (window.__reveal = []);
  const visible = (el) => Boolean(el && !el.hidden && getComputedStyle(el).display !== 'none' && +getComputedStyle(el).opacity > .05);
  /** The picture in front of the game. */
  function front() {
    const root = document.documentElement.classList, hop = document.getElementById('pg-hop'); // (a jump on the map has a cover of its own: waterfront/playground/hop.js)
    if (hop) return [hop.classList.contains('out') ? 'out' : 'on', hop];
    return [root.contains('loading-photo') ? 'on' : root.contains('loading-photo-out') ? 'out' : null, document.getElementById('loading-view')];
  }
  function onTop(el) {
    const dock = document.getElementById('load-dock'), was = el.style.pointerEvents;
    el.style.pointerEvents = 'auto';
    const all = [[.5, .5], [.1, .1], [.9, .1], [.5, .34], [.2, .8]].every(([x, y]) => { const top = document.elementFromPoint(innerWidth * x, innerHeight * y); return top === el || el.contains(top) || dock?.contains(top); });
    el.style.pointerEvents = was;
    return all;
  }
  /** How often the view is asked for what is missing, and how long after the picture went. */
  const LOOK_MS = 250;
  /** How often the game is asked what the picture still waits for. */
  const PARTS_MS = 500;
  /** What of the city around the start is still to come. */
  const parts = ({ near = {} } = window.__airPerf?.info().ready ?? {}) => Object.keys(near).filter((part) => !near[part]);
  /** What was still to come in the moment the picture began to go. (One frame later a tile from far away can have come in, and the details of the
   *  houses, one shape for all of them, are built anew with it. Nothing leaves the picture for that.) */
  let left = null, watched = null;
  function watchPhoto() {
    if (watched || !document.documentElement) return;
    watched = new MutationObserver(() => { const on = document.documentElement.classList.contains('loading-photo'); left = on ? null : left ?? parts(); });
    watched.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
  }
  let n = 0, was = null, shownAt = Infinity, lookAt = Infinity, partsAt = 0, way = 0, last = null;
  window.__rode = null;
  const tick = (t) => {
    requestAnimationFrame(tick);
    watchPhoto();
    if (!pressed || !document.body) return;
    const w = window.__waterfront, view = globalThis.__fcAirPhase?.view, [state, el] = front();
    const canvas = document.querySelector('#world canvas');
    const f = { t, front: state, covered: null, built: document.body.classList.contains('city-ready'), phase: null, digit: null, cars: {}, race: [],
      again: document.documentElement.classList.contains('loading-photo-again'), dark: +(document.getElementById('race-fade')?.style.opacity || 0) > .02,
      game: Boolean(canvas) && getComputedStyle(canvas).visibility === 'visible', draws };
    draws = 0;
    window.__startView.frame();
    if (state === 'on' && (n++ % 10 === 0 || was !== 'on')) f.covered = onTop(el);
    if (was === 'on' && state !== 'on') { window.__startView.keep(); shownAt = lookAt = t; f.lacks = left ?? parts(); }
    if (state === 'on') { shownAt = lookAt = Infinity; left = null; } // (the cover of a jump is not the photo: it is asked for anew)
    was = state;
    if (rideM && shownAt < Infinity && !window.__rode) {
      const from = performance.now(), { x, z } = w.info().car, all = window.__firsts?.length ?? 0;
      window.__startView.ride(t - shownAt);
      way += last ? Math.min(20, Math.hypot(x - last.x, z - last.z)) : 0;
      // (programs are counted from the moment the car drives: those of the first half mile are made while the race counts 3-2-1)
      last = { x, z, all: way < 1 ? all : last.all, shown: last?.shown ?? all, files: last?.files ?? window.__loadGate?.stats().started ?? 0 };
      f.own = performance.now() - from; f.way = way;
      if (way >= rideM) window.__rode = { ...window.__startView.rode(), shownAt, way, seconds: (t - shownAt) / 1000, fresh: all - last.all, inCount: last.all - last.shown, names: window.__firstNames?.slice(last.all, all) ?? [], files: (window.__loadGate?.stats().started ?? 0) - last.files };
    } else if (t >= lookAt && t - shownAt < watchMs) {
      const from = performance.now();
      window.__startView.note(t - shownAt, t === shownAt);
      f.own = performance.now() - from; // (the test's own work: not the game's stop)
      lookAt = performance.now() + LOOK_MS;
    }
    for (const id of ['early-count', 'race-count']) { const node = document.getElementById(id); if (visible(node) && node.textContent) f.digit = node.textContent; }
    if (f.built && state === 'on' && t >= partsAt) {
      partsAt = t + PARTS_MS;
      const ready = window.__airPerf?.info().ready ?? {}, { waitingFor } = ready;
      // (what the picture lacks by name: the last one says what the poster waited for)
      const lost = (globalThis.__fcAirPhase.leftOut?.missing?.(view.camera) ?? []).map((o) => { const n = []; for (let p = o; p?.parent && n.length < 3; p = p.parent) if (p.name) n.unshift(p.name); return n.join('/') || o.type; });
      f.lacks = [...parts(ready), ...(waitingFor && waitingFor !== 'city' ? [waitingFor] : []), ...lost.map((name) => 'view: ' + name)];
    }
    if (f.built && w && view) {
      const info = w.info(), race = info.race, field = race.field, cam = view.camera, e = cam.matrixWorld.elements;
      f.phase = race.phase;
      f.eye = [12, 13, 14, 8, 9, 10].map((k) => +e[k].toFixed(3)); // (where the camera is, and the way it looks away from)
      for (const o of view.scene.children) if (/^race-(rival|grid):/.test(o.name) && o.visible && o.children[0]) {
        const b = o.children[0];
        f.cars[o.name + '#' + o.id] = [o.position.x, o.position.y + b.position.y, o.position.z, o.rotation.y, o.rotation.x + b.rotation.x, o.rotation.z + b.rotation.z].map((v) => +v.toFixed(5));
      }
      f.cars.player = [info.car.x, info.car.y + info.rendered.suspension.offset, info.car.z, info.car.heading, info.car.pitch + info.rendered.suspension.pitch, info.car.roll - info.rendered.suspension.roll].map((v) => +v.toFixed(5));
      const drawn = new Map([...(field?.pack?.cars ?? []).map((c) => [c.key, c.shown]), ...(field?.views ?? []).map((c) => [c.key, c.loaded || c.gridBody])]);
      const list = [...(field?.cars ?? []), ...(race.dax ? [{ key: 'race:dax', x: race.dax.pose.x, z: race.dax.pose.z }] : [])];
      drawn.set('race:dax', race.daxView || race.daxGridBody);
      const cross = Math.tan(cam.fov * Math.PI / 360) * cam.aspect;
      for (const c of list) {
        const x = c.x - e[12], z = c.z - e[14], ahead = -(x * e[8] + z * e[10]), side = x * e[0] + z * e[2];
        f.race.push([c.key, ahead > 1 && Math.abs(side) < ahead * cross ? Math.round(ahead) : null, Boolean(drawn.get(c.key))]);
      }
    }
    frames.push(f);
  };
  requestAnimationFrame(tick);
}

async function main() {
  const [dist, outDir = 'reveal-out'] = process.argv.slice(2);
  if (!dist) throw Error('node scripts/qa/waterfront/reveal.mjs <built site> [out folder]');
  await mkdir(outDir, { recursive: true });
  const list = (name, or = '') => (process.env[name] ?? or).split(',').filter((id) => id && id !== '0'), menu = process.env.MENU === '1';
  /** The places that open one after the other, each in an empty browser. Without any: the opening race, `courses` and a jump. */
  const places = [...list('VIEW').map((view) => ({ name: 'chosen-' + view, address: `?view=${view}&enter=driver` })),
    ...list('START').map((start) => ({ name: (menu ? 'menu-' : 'start-') + start, start, address: menu ? `?start=${start}&opening=1` : '' }))];
  const [width, height] = (process.env.SIZE ?? '960x600').split('x').map(Number), courses = places.length ? [] : list('COURSE', 'wharf');
  const server = await serveDir(dist, 0, { compress: /\.(html|js|mjs|css|json|map|svg|txt|glb|bin)$/, ...(process.env.LINE ? { line: createLine({ mbps: Number(process.env.LINE) / SLOW }) } : {}) });
  const jump = !places.length && process.env.JUMP !== '0', visits = places.length ? 0 : Number(process.env.VISITS ?? 1), software = !process.env.CHANNEL, lateMs = Number(process.env.LATE_S ?? 12) * 1000;
  const browser = await chromium.launch({ channel: process.env.CHANNEL, executablePath: process.env.CHROMIUM_PATH || undefined,
    args: ['--mute-audio', '--ignore-gpu-blocklist', ...(software ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : [])] });
  const errors = [], said = [];
  let context = null, page = null, profiler = null;
  /** One visit, up to the press. `fresh`: in an empty browser. */
  async function visit({ start, address = '' } = {}, fresh = true) {
    await page?.close();
    if (fresh) {
      await context?.close();
      context = await browser.newContext({ viewport: { width, height } });
      if (SLOW > 1) await context.addInitScript(slowClock, SLOW);
      await context.addInitScript(`window.__startView = (${installStartView})()`);
      await context.addInitScript(record, { gpu: process.env.GPU ?? null, draw: process.env.DRAW !== '0', limit: String(LIMIT_S), cold: process.env.COLD === '1', firstMs: Number(process.env.FIRST_MS ?? 0), linkMs: process.env.LINK_MS === 'mac' ? 'mac' : Number(process.env.LINK_MS ?? 60), watchMs: RIDE_M ? 0 : lateMs, rideM: RIDE_M });
      // (a player gets the starts in a random order: this browser says that only this one is left)
      // (a test browser opens at the Ferry Building by itself, and the draw of a visitor never gives that one first)
      if (start && start !== 'ferry' && !address) await context.addInitScript((id) => { localStorage.setItem('fog-city-starts.v1', JSON.stringify({ last: 'none', left: [id] })); Object.defineProperty(navigator, 'webdriver', { get: () => false }); }, start);
    }
    page = await context.newPage();
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => { if (['warning', 'error'].includes(m.type()) && !NOISE.test(m.text())) said.push(m.text().slice(0, 200)); });
    await page.goto(`http://127.0.0.1:${server.address().port}/${address}`, { waitUntil: 'domcontentloaded' });
    if (!address) await page.locator('#early-race').click({ timeout: 60000 });
  }
  const cut = () => page.evaluate(() => window.__reveal.splice(0));
  const phase = (want, ms = 300000) => page.waitForFunction((p) => window.__waterfront?.info().race.phase === p, want, { timeout: ms });
  const reports = [];
  /** The drive after the start: what broke its rules, and its numbers. */
  async function ride() {
    await page.waitForFunction(() => window.__rode, null, { timeout: RIDE_AT_MOST_MS * Math.max(1, SLOW / 2) }).catch(() => {});
    if (profiler) {
      const { profile } = await profiler.send('Profiler.stop'), ended = await page.evaluate(() => performance.now()), pressed = await page.evaluate(() => window.__rode?.shownAt ?? 0);
      await writeFile(path.join(outDir, 'profile.json'), JSON.stringify({ k: SLOW, ride: { profile, t: { ended, pressed } } }));
      profiler = null;
    }
    const d = await page.evaluate(() => window.__rode);
    if (!d) return { broke: { ride: `the drive did not reach ${RIDE_M} m` }, info: {} };
    await writeFile(path.join(outDir, 'drive.json'), JSON.stringify(d, null, 1));
    // (each graphics program of the visit: when it was first drawn, by what, and three's key of it, which says how two of them differ)
    const programs = await page.evaluate(() => {
      const of = new Map((window.__fcFrameTest?.renderer.info.programs ?? []).map((p) => [p.program, p.cacheKey]));
      return (window.__firstPrograms ?? []).map((p, i) => ({ t: Math.round(window.__firsts[i]), name: window.__firstNames[i], key: of.get(p) ?? null }));
    });
    await writeFile(path.join(outDir, 'programs.json'), JSON.stringify({ shownS: d.shownAt / 1000, programs }));
    const at = (ms) => (ms / 1000).toFixed(1), list = [...d.held.map(([what, n, ms, from]) => `${n} x ${what} left out for ${at(ms)} s at ${at(from)} s`),
      ...d.came.map(([what, n, meters, from, to]) => `${n} x ${what} came late, ${meters} m from the camera, ${at(from)} to ${at(to)} s`)];
    return { broke: { ride: list.length ? `${d.held.length} kinds left out, ${d.came.length} came late: ${list.slice(0, 40).join(', ')}` : null, fresh: d.fresh > FRESH ? `${d.fresh} new graphics programs` : null },
      info: { rideS: +d.seconds.toFixed(1), rideM: Math.round(d.way), fresh: d.fresh, inCount: d.inCount, files: d.files, leftOut: d.held.reduce((sum, row) => sum + row[1], 0), cameLate: d.came.reduce((sum, row) => sum + row[1], 0) } };
  }
  /** Out of the race. */
  const leave = () => page.evaluate(() => new Promise((done) => { const step = () => { const p = window.__waterfront.info().race.phase; if (p === 'idle') { clearInterval(timer); done(); } else document.getElementById('race-back').click(); }; const timer = setInterval(step, 500); }));
  /** What came into the view of the last start since the picture began to go. */
  async function late() {
    await page.waitForTimeout(lateMs * SLOW);
    await page.evaluate(() => { window.__late = window.__startView.late(); });
    await page.waitForTimeout(1000);
    // (a computer without a graphics chip draws one picture in 4 s: without a new one what drives past would stand still)
    const draws = await page.evaluate((most) => new Promise((done) => {
      const { frames } = window.__startView, until = performance.now() + most, timer = setInterval(() => { const drew = window.__startView.frames >= frames + 3; if (drew || performance.now() > until) { clearInterval(timer); done(drew); } }, 50);
    }), 60_000);
    if (!draws) return [['the game draws no picture any more', 1, 0, 0]];
    return page.evaluate(() => {
      const view = window.__startView, look = (before) => { window.__drawNow = true; const rows = view.seen(view.late(before)); window.__drawNow = false; return rows; };
      const rows = look(window.__late);
      view.forget(/\/tile:/); // (as if the streets had not been there: the rule must see them)
      return look().length ? rows : [['the rule sees nothing', 1, 0, 0]];
    });
  }
  const named = (rows) => (rows.length ? rows.map(([what, share, meters, count, from, to]) => `${count} x ${what.replace('/Scene/', '')} (${(share * 100).toFixed(2)} % of the view, ${meters} m${from === undefined ? '' : `, ${(from / 1000).toFixed(1)} to ${(to / 1000).toFixed(1)} s after the picture began to go`})`).join(', ') : null);
  async function start(name, { race = true, opens = false } = {}) {
    if (process.env.SHOTS) {
      await page.waitForFunction(() => window.__reveal.some((f) => f.front === 'on'), null, { timeout: 60000 });
      await page.waitForTimeout(600);
      await page.screenshot({ path: path.join(outDir, name + '-poster.png'), timeout: 120000 });
    }
    if (race && RIDE_M) {
      await page.waitForFunction(() => window.__waterfront && document.body.classList.contains('city-ready'), null, { timeout: 300000 });
      await page.evaluate(() => window.__waterfront.raceTest({ autopilot: { race: true, seed: 'field:2' } }));
      if (process.env.PROFILE) {
        profiler = await context.newCDPSession(page);
        await profiler.send('Profiler.enable');
        await profiler.send('Profiler.setSamplingInterval', { interval: 2000 });
        await profiler.send('Profiler.start');
      }
    }
    if (race) await phase('racing');
    else await page.waitForFunction(() => { const f = window.__reveal, i = f.findIndex((x) => x.front === 'on'); return i >= 0 && f.at(-1).front === null; }, null, { timeout: 300000 });
    if (process.env.SHOTS) await page.screenshot({ path: path.join(outDir, name + '.png') });
    const drove = race && RIDE_M ? await ride() : null;
    if (!drove) await page.waitForTimeout(race ? 6000 : 3000);
    // (a visit counts from the press; a race and a jump from the first frame after they were asked for)
    const pressed = opens ? await page.evaluate(() => window.__pressedAt) : undefined, frames = await cut();
    const result = judge(frames, { race, pressed, soonS: opens ? SOON_S : Infinity, smoothS: SMOOTH_S, ...(drove ? { smoothMs: Infinity } : {}) });
    if (drove) { Object.assign(result, drove.broke); Object.assign(result.info ?? {}, drove.info); } else await looked(result);
    await writeFile(path.join(outDir, name + '.json'), JSON.stringify(frames));
    reports.push([name, result]);
    console.log(name, JSON.stringify(result.info ?? {}), await page.evaluate(() => JSON.stringify(window.__fcCurtain?.info() ?? null)));
    for (const [rule, broke] of Object.entries(result)) if (rule !== 'info') console.log(`  ${broke ? 'FAIL' : 'pass'} ${rule}${broke ? ': ' + broke : ''}`);
  }
  /** The rules about the start view: what is missing in it, what came later, who walks there. */
  async function looked(result) {
    const came = await late();
    const [looks, gaps] = await page.evaluate(() => { window.__drawNow = true; const rows = window.__startView.missing(); window.__drawNow = false; return [window.__startView.looks, rows]; });
    result.missing = looks ? named(gaps) : 'the view was not looked at';
    const people = await page.evaluate(() => window.__waterfront.info().crowd ?? 0);
    result.whole = said.length ? [...new Set(said.splice(0))].join(' | ') : people < 50 ? `${people} people in the street` : result.whole;
    result.late = named(came);
  }
  try {
    for (const place of places) {
      await visit(place);
      await start(place.name, { race: !place.address, opens: true });
    }
    if (!places.length) {
      await visit();
      await start('first-start', { opens: true });
    }
    for (const id of courses) {
      // (out of the race before, and into one that starts somewhere else)
      await leave();
      await cut();
      await page.evaluate((course) => window.__waterfront.raceTest({ course }), id);
      await start('race-' + id);
    }
    if (jump) {
      await leave();
      await page.waitForFunction(() => window.__fogPlayground?.jumpToWaypoint, null, { timeout: 120000 });
      await cut();
      await page.evaluate((to) => { window.__fogPlayground.setWaypoint(to); window.__fogPlayground.jumpToWaypoint(); }, JUMP);
      await start('jump', { race: false });
    }
    for (let n = 2; n <= visits; n++) {
      await visit({}, false);
      await start('visit-' + n, { opens: true });
    }
  } finally {
    await browser.close();
    server.close();
  }
  const broken = reports.flatMap(([name, r]) => Object.entries(r).filter(([rule, v]) => rule !== 'info' && v).map(([rule]) => `${name}: ${rule}`));
  if (errors.length) broken.push('page errors: ' + errors.join(' | '));
  if (reports.length < places.length + visits + courses.length + jump) broken.push('a start is missing');
  console.log(broken.length ? `FAIL (${broken.length}): ${broken.join(', ')}` : 'PASS: the game shows only when it is ready');
  process.exit(broken.length ? 1 : 0);
}

if (process.argv[1] && import.meta.url === new URL('file://' + path.resolve(process.argv[1])).href) await main();
