// Shader gate (air-perf, 2026-12-01): an object whose shader is not compiled yet is not drawn until the
// GPU has compiled it in the background, instead of stopping the frame for the compile.
//
// While the player drives, district models keep arriving with materials the city has not drawn before
// (some 150 new shader programs in the first minute of the ride along). three compiles a program on its
// first draw and waits for it there: on the built copy at CPU x3 that was up to 30 % of the main thread
// and frames of 0.3 to 2 s. With KHR_parallel_shader_compile the browser can compile in the background,
// so here, once the city is playable:
//   - a draw in a scene pass (not the shadow pass, not a full-screen pass) whose material has no program
//     yet is skipped, and the object is queued;
//   - after the frame, the queued objects are compiled with renderer.compile (no wait: it only starts the
//     work), and their draws are skipped until three's program.isReady() says the program is linked,
//     at most MAX_WAIT_MS (then it draws and waits as before).
// A new model shows up a few frames later than before; nothing else changes. Off without the extension,
// with the renderer's shader error check on (the dev server reads each compile log: that waits anyway),
// with ?quality=cinema, ?trailer=, or ?shaderGate=0. window.__airPerf.info().shaderGate has its counts.
const MAX_WAIT_MS = 1500;
/** In play (air-perf 4) a program that is still linking is waited for this long before a draw stops for it:
 *  one forced link made the frame wait for every program queued before it (seconds, at a race start). */
const PLAY_MAX_WAIT_MS = 8000;
/** While the menu waits for the city, where new programs are drawn at the graphics process's own pace: a first visit links
 *  them in 2 to 6 s (Mac, 2026-12-24), and a draw that stops for one waits for all before it. */
const PACED_WAIT_MS = 12000;
/** A program that waits longer than this does not keep the start waiting. */
const PENDING_MAX_MS = 15000;
/** First draws of a linked program per frame, in ms (at least one). three reads the program's uniforms on
 *  that draw, a round trip to the GPU process: 5 to 15 ms each while a district arrives. */
const FIRST_USE_MS = 3, SETTLE_FIRST_USE_MS = 40;

/** Questions to the GPU "is this program linked" (program.isReady). In Safari's engine each one stops the page until
 *  another process has answered: 8 % of the main thread in a race (2026-12-24). So a frame asks for this long at most
 *  (at least one question), and a program that was not linked is asked about again some frames later, not at every draw. */
const ASK_MS = 1, SETTLE_ASK_MS = 8;
/** The same for the row of programs there (link-queue.mjs turn): between two questions, before a drive and in it. */
const ROW_REST_MS = 30, DRIVE_REST_MS = 200;
export const ASK_AGAIN_FRAMES = [1, 2, 4, 8];
/** Only there. In Chrome a question is quick until the graphics process is behind; then one took 50 ms in a frame. There a
 *  frame stops asking after CHROME_ASK_MS and goes on in the next one, with no waiting turns. ?askLimit=1 (as in Safari), 0 (no limit at all). */
const CHROME_ASK_MS = 2;
/** No limit for this long after a drive begins, in any browser: 80 objects round the car ask at once then, and under
 *  either limit they came up to a second late (Mac, 2026-12-24). */
const START_FREE_MS = 5000;
/** freeAt(playing, now): true in the first START_FREE_MS after play begins. One call a frame. */
export function createStartWindow(ms = START_FREE_MS) {
  let since = null;
  return (playing, now) => { if (!playing) since = null; else since ??= now; return since !== null && now - since < ms; };
}
export function asksLimited(params, vendor = globalThis.navigator?.vendor ?? '') {
  const flag = params.get('askLimit');
  return flag === null ? vendor.startsWith('Apple') : flag !== '0';
}

import { Group, Sphere, Vector3, Vector4 } from 'three';
import { phase, settleShare } from './ready.js';
import { COST_MS, MENU_AT_LEAST, MENU_COST_MS, PHOTO_AT_LEAST, PHOTO_COST_MS, PHOTO_PRICE, SETTLE_COST_MS, STORED_PRICE, STORED_READS, createStoredWatch, installFirstDrawPace } from './first-draw-pace.mjs';
import { createFirstLooks, createPhotoPrograms } from './behind-photo.mjs';
import { createLinkQueue, MOST, MOST_AHEAD, MOST_BEHIND_MENU, MOST_IN_PLAY } from './link-queue.mjs';
import { BESIDE, KEEP_MADE_MS, OTHERS } from './ready-made.mjs';
import { endUnfollowed } from './open-ready-made.mjs';
import { createDrawPicker, withStandIns } from './menu-draws.mjs';
import { createChanges } from './changed-materials.mjs';
import { createMirrorGate } from './mirror-first-draws.mjs';
import { createSidesGate } from './two-sides.mjs';
import { toWay } from './first-stretch.mjs';
import { inView, isMissed, mayPrepare, ofShownLandmark } from './look-around.js';
import { HIDDEN_LARGE, standInFor, unseenPaints } from './soon-programs.mjs';
import { isAnswered } from '../menu-starts/asked.mjs';
import { photoHides } from '../menu-starts/loading-photo.mjs';
import { LOOKING } from '../load-time/early-programs.mjs';
import { signalMark } from '../load-time/signals.mjs';
import { lookAround } from '../../src/render/look-around.ts';

/** ready(program): isReady() within the frame's time for questions; false when it may not be asked now. */
export function createReadyAsker({ now = () => performance.now(), turnsOff = false } = {}) {
  const state = new WeakMap(); // program -> { frame: when it may be asked again, no: answers "not linked" so far }
  let frame = 0, spent = 0, asked = 0, here = 0, denied = 0, turns = 0; // (turns: the frames it takes to ask everyone who waits)
  return {
    asked: () => asked,
    frame() { turns = Math.ceil(denied / Math.max(1, here)); frame++; spent = here = denied = 0; },
    ready(program, budgetMs = ASK_MS) {
      const s = state.get(program);
      if (s === true) return true;
      if (s && frame < s.frame) return false;
      if (spent >= budgetMs) { denied++; return false; }
      const t0 = now(), yes = program.isReady();
      spent += now() - t0; asked++; here++;
      if (turnsOff) { if (yes) state.set(program, true); return yes; }
      const no = (s?.no ?? 0) + 1;
      state.set(program, yes ? true : { no, frame: frame + ASK_AGAIN_FRAMES[Math.min(no, ASK_AGAIN_FRAMES.length) - 1] + turns });
      return yes;
    },
  };
}

/** While the menu shows, linked programs that no draw has used yet are made ready to use, this long a frame (at least one).
 *  three reads a program's uniforms on its first draw, a round trip to the graphics process. The start links about 80
 *  programs that the menu's view never draws, so the first frame of a drive read them all: 155 ms of a 450 ms frame
 *  (Mac, High, 2026-12-24). ?primePrograms=0 turns it off. */
const PRIME_MS = 4;
/** A frame asks this many programs that turn out not to be linked, then it leaves the rest for the next frame. */
const PRIME_MISSES = 4;
export function createPrimer({ now = () => performance.now(), budgetMs = PRIME_MS, misses = PRIME_MISSES, onReady = () => {}, readProgram = (program) => { program.getUniforms(); program.getAttributes(); } } = {}) {
  const done = new WeakSet();
  let at = 0; // where the next frame goes on in the list
  /** Returns how many programs this call made ready. */
  return (programs) => {
    const t0 = now();
    let primed = 0, missed = 0;
    for (let i = 0; i < programs.length; i++) {
      const program = programs[at++ % programs.length];
      if (done.has(program)) continue;
      if (!program.isReady()) { if (++missed >= misses) break; }
      else { readProgram(program); done.add(program); onReady(program); primed++; }
      if (now() - t0 >= budgetMs) break;
    }
    at %= Math.max(1, programs.length);
    return primed;
  };
}

/** Also in the menu: a material that got its maps after the start's warm-up, or an object made since, needs another program.
 *  The scene is read READ_A_FRAME objects a frame, and up to COMPILE_A_FRAME of those are handed to renderer.compile (it only
 *  starts the work); then a rest, and the scene is read again for what has changed. */
const READ_A_FRAME = 300, COMPILE_A_FRAME = 12, READ_REST_FRAMES = 60;
export function createLateCompiler({ compile, read = READ_A_FRAME, most = COMPILE_A_FRAME, rest = READ_REST_FRAMES } = {}) {
  const done = new WeakMap(); // material -> the versions and kinds of object it was compiled for
  let stack = null, resting = 0;
  const kind = (o, m) => `${m.version}|${o.isInstancedMesh ? 1 : 0}${o.instanceColor ? 1 : 0}${o.isSkinnedMesh ? 1 : 0}${o.isBatchedMesh ? 1 : 0}${o.receiveShadow ? 1 : 0}|${Object.keys(o.geometry?.attributes ?? {}).join()}`;
  /** One frame's share. Returns how many objects it handed over. */
  return (scene) => {
    if (!stack) { if (resting-- > 0) return 0; stack = [scene]; }
    const list = [];
    for (let n = 0; n < read && stack.length && list.length < most; n++) {
      const o = stack.pop();
      for (const c of o.children) stack.push(c);
      if (!o.material || !(o.isMesh || o.isPoints || o.isLine || o.isSprite)) continue;
      let fresh = false;
      for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
        const k = kind(o, m), had = done.get(m);
        if (had?.has(k)) continue;
        if (had) had.add(k); else done.set(m, new Set([k]));
        fresh = true;
      }
      if (fresh) list.push(o);
    }
    if (!stack.length) { stack = null; resting = rest; }
    if (list.length) compile(list);
    return list.length;
  };
}

// Early first frame (2026-12-19). Until now the gate began at the first playable frame, so that frame drew
// every object of the start and waited, one program after the other, for the GPU to finish all of them: on a
// first visit (no shader cache) 6.4 s of the 13.4 s before the menu answered on an M5 Max (fogcity.fun,
// 196 programs), and the main thread did nothing else in that time. openShaderGate() (main.js, when the
// start is built) starts the gate before that frame instead: the frame draws what is linked, the menu
// answers, and the rest of the start appears over the next frames as its programs finish in the background.
//   - a program the start's own compile (start-queue.js warmPrograms) began is waited for like one the gate
//     began: its draws are skipped until program.isReady();
//   - the shadow pass compiles its depth programs on their first draw, and three has no way to begin those
//     ahead: while the early start lasts they come at most EARLY_DEPTH_MS a frame (an object casts its
//     shadow a few frames late).
// Off with ?earlyFrame=0 (the gate then begins at the first playable frame, as before).
const EARLY_DEPTH_MS = 24;
/** The early start ends when nothing is held back any more, or after this long. */
const EARLY_MAX_MS = 20000;
/** In the early start a draw waits this long for its program before it stops the frame for it. */
const EARLY_WAIT_MS = 6000;
let open = null;
/** The waiting programs that no draw asks about any more leave here (pending: program -> since when it waits).
 *  Released: three deleted it with its last material, and its isReady() never says yes again (it stays null), so the
 *  start waited for it for ever (Mac, first visit, 2026-12-24). Linked: at most `most` are asked per call, in turns.
 *  Too old: a second guard. */
export function settlePending(pending, { isReady, now, maxMs, most = 12 }) {
  let asked = 0;
  for (const [program, since] of [...pending]) {
    if (program.program === undefined || program.usedTimes === 0 || now - since > maxMs) { pending.delete(program); continue; }
    if (asked++ >= most) continue;
    pending.delete(program);
    if (!isReady(program)) pending.set(program, since); // (to the end of the row: the next call asks others)
  }
  return pending.size;
}
/** Things nearer than this get their programs before the rest. */
const NEAR_M = 60;
const near = new Vector3(), corner = new Vector4(), ball = new Sphere();
/** The city's own surfaces: without them the car drives over open water (Mac, first visit, 2026-12-24). */
const ESSENTIAL = /^fc:(ground|road|building|freeway)/;
/** A landmark nearer than this is as important as the street: the walls of the Ferry Building came 5 s late (Mac). */
const LANDMARK_M = 100;
/** Any other one is sent out this often; then it stands no longer in front of the others (its object is not drawn there). */
const MENU_TRIES = 3;
/** What is drawn soon (first-stretch.mjs soonDrawn) is sent out in this many pictures; nobody waits longer for one of these programs. */
const SOON_TRIES = 60;
/** The scene is looked through for such things this often (hidden ones too), so many objects and so many new paints a picture. */
const SOON_LOOK_MS = 400, SOON_READ = 2500, SOON_AT_ONCE = 6;
/** Once nothing else is on the way, the start waits this long at most for the menu to draw the programs that are left.
 *  (Mac, first visit: 8 s of it took no more stops away than the first seconds did, and the player waits.)
 *  It gives up sooner when fewer than LEFT_A_SECOND go out a second: such a chip would not finish anyway. */
export const LEFT_MS = 3000, LEFT_LOOK_MS = 2000, LEFT_A_SECOND = 4;
/** Only the time in which these programs are the reason counts: ask() is called while they are, pause() when the start
 *  waits for something else. left: programs not drawn yet; dear: they are not stored; drawn: how many went out so far. */
export function createLeftOver({ now = () => performance.now() } = {}) {
  let last = null, ms = 0, first = null, over = false;
  return {
    pause() { last = null; },
    ask(left, dear, drawn) {
      if (over || left === 0 || !dear) { last = null; return false; }
      const t = now();
      first ??= drawn;
      if (last !== null) ms += Math.min(1000, t - last); // (a longer gap was another reason)
      last = t;
      over = ms >= LEFT_MS || (ms >= LEFT_LOOK_MS && (drawn - first) * 1000 / ms < LEFT_A_SECOND);
      return !over;
    },
  };
}
/** Behind the poster nobody sees a stop. There the programs that a picture waited for are read right after it, for this long,
 *  what somebody would miss first: the next picture then draws as many of them as the pace allows. (Only one that is not read
 *  yet can go out in a picture: four a second, and a first visit has some 300, Mac, 2026-12-25.) `take(program)`: reads it if
 *  it is linked. */
export function createReadAhead({ take, now = () => performance.now(), budgetMs = 40 }) {
  const awaited = new Map(); // program -> its rank (0 before 1 before 2)
  return {
    /** The picture that is being drawn left something out because of this program. */
    awaits(program, rank) { if (!(awaited.get(program) <= rank)) awaited.set(program, rank); },
    /** The picture is drawn. `may`: programs may be read now. */
    frame(may) {
      const t0 = now();
      if (may) for (const [program] of [...awaited].sort((a, b) => a[1] - b[1])) {
        if (now() - t0 > budgetMs) break;
        take(program);
      }
      awaited.clear();
    },
  };
}
/** Behind the photo: how long a frame reads programs ahead, and how many first draws are timed to learn what one costs. */
const PHOTO_READ_MS = 40, PROBES = 5;
/** In a drive: how long a frame reads the programs of shadows that the last picture left out. */
const SHADOW_READ_MS = 4;
/** An essential program that no draw could reach after this many tries does not keep the start waiting. */
const TRIES = 40;
const grounds = new WeakMap(); // geometry -> wide and low
function isGround(object) {
  const g = object.geometry;
  if (!g || object.isInstancedMesh || object.isBatchedMesh) return false;
  let flat = grounds.get(g);
  if (flat === undefined) {
    if (!g.boundingBox) g.computeBoundingBox();
    const b = g.boundingBox, x = b.max.x - b.min.x, y = b.max.y - b.min.y, z = b.max.z - b.min.z;
    const [low, , wide] = [x, y, z].sort((p, q) => p - q);
    grounds.set(g, flat = wide > 40 && low < wide / 6);
  }
  return flat;
}
/** People made ahead in the menu (promenade/view.js rehearse): the late compiler takes them at once, not on its next round. */
const ahead = [];
let takesAhead = false; // (a gate is there that empties the list)
export function readyAhead(root) { if (takesAhead) root.traverse((o) => { if (o.isMesh) ahead.push(o); }); }
/** main.js, once the start is built and before its first frame is drawn. */
export function openShaderGate() { open?.(); }

/** Does it go past the gate? What has no view test is an effect or stands in a picture of its own (a tree's card, a mirror) and must be
 *  drawn when it is asked for. A person's body waits like the rest, and what says so itself (userData.inTurn: the parked cars, whose
 *  simple bodies stand there until then). */
export const goesFree = (object) => object.frustumCulled === false && object.userData.crowdCompact !== true && object.userData.inTurn !== true;

/** The kinds of object that one depth material makes different programs for, as bits (src: three's WebGLPrograms.getParameters). */
const kindOf = (o) => 1 << ((o.isBatchedMesh ? 1 : o.isInstancedMesh ? 2 : o.isSkinnedMesh ? 3 : 0) + (o.geometry?.morphAttributes?.position ? 4 : 0) + (o.isInstancedMesh && o.morphTexture ? 8 : 0));

/** The shadow pass of a drive. Its programs are made at their first draw, and the page waits for each one behind all that is on its
 *  way. So a picture makes one at most, and only while no other new one is on its way: that shadow comes a few pictures later. */
export function createShadowTurns() {
  const met = new WeakMap(); // depth material -> the kinds of object it was drawn for
  let made = false; // (this picture made a program for a shadow)
  return {
    isNew: (material, object) => !((met.get(material) ?? 0) & kindOf(object)),
    may: (lineIsFree) => !made && lineIsFree,
    drawn(material, object, madeOne) { met.set(material, (met.get(material) ?? 0) | kindOf(object)); made ||= madeOne; },
    picture() { made = false; },
  };
}

/** What a new program is for: 0 what a drive cannot begin without (the player's own car, the ground, roads and
 *  buildings of the city's tiles), 1 what is near or a person, or behind the poster what somebody would miss, 2 the rest.
 *  In a drive a better version waits for its turn like the rest: the old one stands there until all of it is drawn (three
 *  walls of the Ferry Building in one picture were a stop of 0.3 s, three seconds after the poster went).
 *  now: { settling, leftOut, mine } (ready.js phase); missed: would somebody miss it in this view? */
export function rankOf(object, material, camera, now, missed) {
  if (!now.settling && now.leftOut?.better(object)) return 1;
  if (ESSENTIAL.test(material?.name ?? '')) return 0;
  const mine = now.mine?.();
  if (mine) for (let o = object; o; o = o.parent) if (o === mine) return 0;
  const bounds = object.boundingSphere ?? object.geometry?.boundingSphere;
  if (!bounds || object.frustumCulled === false) return 1;
  let landmark = false;
  for (let o = object; o && !landmark; o = o.parent) landmark = o.name.startsWith('landmark:');
  ball.copy(bounds).applyMatrix4(object.matrixWorld);
  const d = near.setFromMatrixPosition(camera.matrixWorld).distanceTo(ball.center) - ball.radius;
  // (a wide, low shape around the camera is ground or road: without it the bay shows through)
  if ((d < 0 && isGround(object)) || (landmark && d < LANDMARK_M)) return 0;
  return d < NEAR_M || (now.settling && missed(object, camera)) ? 1 : 2;
}

/** A car on the race's grid, hidden until its programs are there (race/field-game.js, race/pack-view.js). */
const ofTheGrid = (o) => { for (; o; o = o.parent) if (/^race-(grid|pack):/.test(o.name)) return true; return false; };
/** A WeakSet that knows how many went in. */
class Counted extends WeakSet {
  count = 0;
  add(it) { if (!this.has(it)) this.count++; return super.add(it); }
}

/** lookAround: objects out of view reach the draw hooks (look-around.js), so the menu can draw them for their program. */
export function installShaderGate({ renderer, enabled = true, lookAround: drawsOutOfView = true, slow = false }) {
  const stats = { on: false, skipped: 0, compiled: 0, waited: 0, timedOut: 0, firstUses: 0, firstUseWaits: 0, primed: 0, late: 0, met: 0 }; // (met: programs a picture has asked for)
  const slowLog = typeof location !== 'undefined' && new URLSearchParams(location.search).get('gateLog') === '1' ? (stats.slow = []) : null;
  const gl = renderer?.getContext?.();
  if (!enabled || !gl || !renderer.extensions?.get?.('KHR_parallel_shader_compile')) return stats;
  signalMark('programs-beside'); // (the loading bar: load-time/bar.js)
  const props = renderer.properties;
  const watch = createStoredWatch();
  /** three reads a program's uniforms and attributes on its first draw. Here, before it, so that the time is known. */
  function readProgram(program) {
    if (!read.has(program)) { const t0 = performance.now(); program.getUniforms(); watch.note(performance.now() - t0); }
    program.getAttributes();
  }
  const queue = new Set();
  const pending = new Map(); // program -> first skip time
  const unseen = new WeakMap(); // material without a program -> first skip time
  const fresh = new WeakSet(); // programs the gate compiled that no draw has used yet
  const known = new WeakSet();
  let firstUseMs = 0; // spent on first draws in this frame
  const limited = asksLimited(new URLSearchParams(globalThis.location?.search ?? ''));
  const startWindow = createStartWindow();
  const prime = new URLSearchParams(globalThis.location?.search ?? '').get('primePrograms') === '0' ? null : createPrimer({ readProgram, onReady: (p) => { read.add(p); linked.add(p); } });
  // (the pictures of a person's body are plain data, which the texture gate does not hold back: the menu sends them, one a frame)
  const bodyPictures = new Set();
  const compileNow = (list) => {
    for (const o of list) if (o.userData?.crowdCompact) for (const t of [o.material.map, o.material.normalMap]) if (t) bodyPictures.add(t);
    stand.list = list; try { renderer.compile(stand, camera, scene); } catch { /* compiled by its first draw */ } stand.list = []; };
  takesAhead = prime !== null;
  const compileLate = prime && createLateCompiler({ compile: compileNow });
  let starting = false; // (in the first seconds of a drive)
  const free = !limited && new URLSearchParams(globalThis.location?.search ?? '').get('askLimit') === '0';
  const asker = createReadyAsker({ turnsOff: !limited });
  // (how many programs a frame may draw for the first time: first-draw-pace.mjs; while the graphics process is behind, nothing is asked)
  const pace = installFirstDrawPace(gl, { stored: watch.stored, safari: globalThis.navigator?.vendor?.startsWith('Apple') === true, flag: new URLSearchParams(globalThis.location?.search ?? '').get('firstPace'),
    costMs: () => photo ? PHOTO_COST_MS : document.body?.classList.contains('playing') ? COST_MS : phase.settling ? SETTLE_COST_MS : MENU_COST_MS });
  if (pace) stats.pace = pace.stats;
  // Behind the loading photo of the first start (behind-photo.mjs), in front of the start menu or behind it: on until it fades. (Not when it
  // comes back for another race: the old place stands under it then until it covers all. Not in Safari's engine, which has no pace.) ?photoWork=0: off.
  const photoUp = () => photoHides() && !globalThis.document?.documentElement?.classList.contains('loading-photo-again');
  let photo = pace && photoUp() && renderer.info?.programs && new URLSearchParams(globalThis.location?.search ?? '').get('photoWork') !== '0'
    ? createPhotoPrograms({ may: (kind) => { if (!listed()) return mayBehind(kind === 'view' ? misses(shown.object, shown.material) : kind !== 'aside'); pace.note(); return true; }, note: () => { if (live) pace.note(); } }) : null;
  /** Without a list: a picture brings many of the programs that the photo waits for, whatever they seem to cost. What stands out of view, or what nobody
   *  would miss in it, goes by that cost, and not in the photo's last second. */
  let awaited = false; // (some of the first kind went out, and the chip still makes them)
  const shown = { object: null, material: null }; // (what the draw that runs now is about)
  function mayBehind(needed) { const may = (needed || !rests) && pace.may(!needed ? 0 : isAnswered() ? PHOTO_AT_LEAST : MENU_AT_LEAST); awaited ||= may && needed; return may; }
  /** Would somebody miss it? (And the photo waits for every part of a landmark that takes the place of its light version.) */
  const misses = (object, material) => phase.leftOut?.better(object) || rank(object, material) < 2;
  // Safari's engine has no pace, but it needs the row of programs (below) most: `alone`, every program waits for its turn there. ?linkRow=0: off.
  const alone = !pace && photoUp() && Boolean(renderer.info?.programs) && new URLSearchParams(globalThis.location?.search ?? '').get('linkRow') !== '0';
  // The same for the shadows of the drive after it: one whose program is still being linked is left out for a few pictures. The page
  // would wait for all that the browser links before it: 0.9 s, one second after the photo.
  // (`alone`: also what the picture itself needs, while the photo is up. Its first draw makes the chip's version there, and the next question waits for all of
  // those: so many new ones with a picture as a slow chip gets.)
  let begun = 0;
  const later = photo || alone ? createPhotoPrograms({ may: () => !alone || !photoUp() || begun++ < PHOTO_AT_LEAST }) : null;
  let drawing = null; // the scene that is being drawn, also while its shadow map is
  const drawn = new Counted(); // programs a scene draw has used
  const read = new WeakSet(); // programs whose uniforms three has read (a question to the graphics process)
  const linked = new WeakSet(); // programs known to be linked: no question is needed
  // The row in which they go to the chip (link-queue.mjs), from phase.inTurn() on. It stays after the photo: the rest of the row goes beside the drive.
  // (While the start menu stands in front of a slow computer's start without a list, few go at once: sixty in one go stopped the page there for 4 to 7 s, and a
  // press had no answer for so long. Once somebody waits, they go: the photo is in front then.)
  const rush = () => !alone && (!slow || listed() || isAnswered());
  const atOnce = () => rush() ? MOST : MOST_BEHIND_MENU;
  const wasRead = (p) => { read.add(p); linked.add(p); };
  const links = photo || alone ? createLinkQueue({ gl, rush, known: wasRead, read: alone ? (p) => { later.readAhead(Infinity, (q) => q !== p, [p]); wasRead(p); } : null }) : null;
  // Programs of the start that were made while the page built the street (ready-made.mjs), and those that still come.
  const made = photo ? phase.readyMade ?? null : null;
  if (!photo) endUnfollowed(phase.readyMade, renderer.info.programs);
  const isMade = (p) => { drawn.add(p); read.add(p); linked.add(p); photo?.known(p); };
  /** Somebody needs this program: the level (link-queue.mjs). One of the start's list has its place there already: only what is missed goes before it. */
  const waits = (p) => made?.waits(p) || links.waits(p);
  function want(p, level) { if (!made?.waits(p)) links.want(p, level); else if (level === 0 || (level === 1 && !photo)) made.want(p); }
  /** Once a frame: the next programs go to the browser, `most` at a time. Those of the start's list first: the others are for things that it
   *  did not draw. While the photo waits for the list, only those of them go that a picture lacks. (awaits: beside twelve others the photo's last few took 20 s.) */
  function linkMore(idle, most) {
    if (made?.left && !photo) made.step({ most: Math.max(0, most - links.flying), ahead: 0 });
    links.frame(idle, made?.left ? Math.min(most, OTHERS) : most, awaits() ? 1 : listed() && made.awaited ? 2 : undefined);
    if (awaits()) links.frame(false, 1);
  }
  // (Does this start have such a list? Then the pictures behind the photo may bring as many new programs as are ready: they are few.)
  let elsewhere = false; // (the player was put in another part of the city: the list is not about that)
  const listed = () => Boolean(made?.fits) && !elsewhere;
  /** Behind the photo of a start without one the chip makes only what the pictures bring, nothing beside them. (main.js asks, too) */
  const unlisted = phase.unlisted = () => photo !== null && live && !listed();
  /** Somebody waits for such a start: the browser gets the programs that the photo waits for, and the others one at a time, when nothing else is there. */
  const awaits = () => photo !== null && !listed() && isAnswered() && !phase.ahead;
  /** Behind the photo the next programs of the list go between two pictures too. The game's own are read in a moment when nothing is on its
   *  way to the graphics process: a question is answered at once then. */
  function makeMore(guess) {
    if (!photo || !photoUp()) return;
    // (while the start menu stands in front, few are on their way: a picture of the page waits for them)
    made.step({ most: Math.max(0, (made.awaited ? BESIDE.atOnce : BESIDE.after) - links.flying), ahead: isAnswered() ? BESIDE.ahead : LOOKING.ahead, used: (p) => drawn.has(p), guess, idle: () => { photo.readAhead(PHOTO_READ_MS, made.sees); }, asks: () => photo.asks(made.sees) });
  }
  if (links) {
    stats.links = links.stats;
    if (photo) { stats.photo = photo.stats; pace.guess(PHOTO_PRICE); }
    // (one that the page made ahead of time and drew is ready for every draw: ready-made.mjs)
    const adopt = (p, isNew) => { const ready = made?.adopt(p); if (ready) return isMade(p); if (isNew && ready === undefined) links.adopt(p); if (!alone || links.waits(p)) (photo ?? later)?.watch(p); };
    for (const p of renderer.info.programs) adopt(p, false);
    renderer.info.programs.push = function (...programs) { for (const p of programs) adopt(p, true); return Array.prototype.push.apply(this, programs); };
    if (made) { made.onDrawn = isMade; stats.made = made.stats; }
    // (held back in the middle of a draw, a program of the new list would be used before the browser has it)
    renderer.domElement?.addEventListener('webglcontextrestored', () => links.end());
    const compile = renderer.compile;
    const wantAll = (what, level) => what.traverse((o) => { for (const m of [o.material].flat()) { const p = m && props.get(m).currentProgram; if (p && waits(p)) want(p, level(o, m)); } });
    const missedNow = (o, m, cam) => rankOf(o, m, cam, { ...phase, settling: true }, isMissed) < 2;
    renderer.compile = function (what, cam, ...rest) {
      const made = links.making(() => compile.call(this, what, cam, ...rest));
      // (what is asked for by itself is still hidden: no picture says that it waits. The photo waits for the landmarks of its view, and for the race's cars)
      if (!what.isScene && cam === phase.view?.camera) wantAll(what, (o, m) => ofShownLandmark(o) || ((photo || (alone && photoUp())) && !listed() && ofTheGrid(o)) ? 0 : missedNow(o, m, cam) ? 1 : 2);
      return made;
    };
    /** main.js, when the camera stands at the start: the programs of what it sees (start-queue.js inView) are asked for, what somebody would miss first. */
    phase.inTurn = (sc, cam, seen) => {
      links.begin();
      renderer.compile(seen, cam, sc);
      wantAll(seen, (o, m) => missedNow(o, m, cam) ? 0 : 1);
      if (alone) links.turn({ restMs: ROW_REST_MS }); else links.frame(false, rush() ? MOST_AHEAD : atOnce(), awaits() ? 1 : undefined);
    };
    /** main.js, between two pieces of the start: the next ones, for those that are done. (With few at once the browser has nothing to do otherwise until the first
     *  picture, a press in the meantime or not.) */
    if (alone || slow) phase.moreLinks = () => { if (!photoUp()) return; if (alone) links.turn({ restMs: ROW_REST_MS }); else if (!live) linkMore(pace.made(), atOnce()); };
  }
  /** Are the chip's programs stored from an earlier visit, as far as one can tell so far? */
  // (the recorder of the start's programs, main.js madeBy, plays a first visit on a computer where they cost nothing)
  const firstVisit = new URLSearchParams(globalThis.location?.search ?? '').has('madeBy');
  const stored = () => firstVisit ? false : !photo ? watch.stored() : listed() ? made.stored : pace.stats.made >= STORED_READS && pace.stats.cost / pace.stats.made < STORED_PRICE;
  const mayAsk = () => !pace || pace.clear() || pace.impatient();
  const ask = (program) => free || starting ? program.isReady() : asker.ready(program, phase.settling || earlyUntil !== 0 ? SETTLE_ASK_MS : limited ? ASK_MS : CHROME_ASK_MS);
  const isReady = (program) => {
    if (linked.has(program)) return true;
    if ((alone && links.waits(program)) || !mayAsk() || !ask(program)) return false;
    linked.add(program);
    return true;
  };
  const met = new WeakSet(); // programs a scene draw has asked about (early first frame)
  let earlyUntil = 0, depthMs = 0, depthLeft = false; // the early start's end (0: not in it); spent on new depth programs in this frame
  const shadows = createShadowTurns();
  // (the texture gate leaves a new object out while its maps wait; its program is compiled meanwhile)
  renderer.__fcShaderGateNote = (cam, sc, material, object) => {
    if (!live || goesFree(object) || renderer.debug.checkShaderErrors) return;
    if ((sc !== scene || cam !== camera) && !(mirrors && cam.userData?.mirror)) { scene = sc; camera = cam; }
    if (props.get(material).currentProgram === undefined) queue.add(object);
  };
  let live = false, scene = null, camera = null; // the last scene pass's scene and camera (the compile target)
  const drawNow = renderer.renderBufferDirect;
  /** Safari's engine: three asks for a program's uniforms in the middle of a draw, and that waits for all that the browser has (3.7 s in the first picture of a first
   *  visit, for 40 things that are never culled or throw a shadow). So behind the photo, and for a shadow in a drive, the thing is left out until the row has read its program. */
  const direct = !alone ? drawNow : function (cam, sc, geometry, material, object, group) {
    const draw = () => drawNow.call(this, cam, sc, geometry, material, object, group);
    if (!live || !material || drawing === null || drawing !== phase.view?.scene || !(sc === null || (sc.isScene && photoUp())) || renderer.debug.checkShaderErrors) return draw();
    if (later.draw(sc === null ? 'shadow' : 'view', () => links.making(draw))) return;
    stats.skipped++;
    const program = props.get(material).currentProgram;
    if (program && links.waits(program)) want(program, sc === null || misses(object, material) ? 0 : 1);
  };
  // First draws in the menu (menu-draws.mjs): these objects are drawn once for their program's sake, in view or not.
  const sent = new Map(); // object -> the program it is drawn for
  const rank = (object, material = object.material) => rankOf(object, material, camera, phase, isMissed);
  const readAhead = createReadAhead({ take(program) { if (!read.has(program) && isReady(program)) { readProgram(program); read.add(program); } } });
  let cityWaited = false, cityMet = false; // (the start waits for the menu's own draws only until the city was ready once)
  let place = phase.place; // (main.js closeCurtain)
  let programsBefore = 0;
  let rankNow = 2, rankHeld = 2; // the most important rank held back in the last frame, and in this one
  let spare = false; // (nothing on screen was held back in the last frame)
  let heldBefore = 0;
  const picker = pace && prime && drawsOutOfView ? createDrawPicker({ programOf: (m) => props.get(m).currentProgram, drawn: (p) => drawn.has(p), able: (o) => mayPrepare(o) && !lookAround.has(o), rank }) : null;
  const tries = new Map(); // essential program -> how often it was sent out
  const went = new WeakMap(); // any other program -> the same
  let essentials = [];
  const callBack = () => { for (const o of sent.keys()) lookAround.delete(o); sent.clear(); };
  let pictures = 0, pictureBefore = 0; // scene draws (while the menu waits for the city, not every frame has a picture)
  function sendOut() {
    if (pictures === pictureBefore) return;
    pictureBefore = pictures;
    callBack();
    spare = pace.stats.held === heldBefore; heldBefore = pace.stats.held;
    const list = picker.frame(scene).filter((f) => (went.get(f.program) ?? 0) < MENU_TRIES);
    stats.menuLeft = list.length;
    // (these go out whatever they cost, and the start waits for them: a stop in the menu is better than a city without streets)
    essentials = list.filter((f) => f.rank === 0 && (tries.get(f.program) ?? 0) < TRIES);
    if (links) for (const { program } of essentials) want(program, 0);
    for (const { object, program } of essentials) {
      if (sent.size >= (photo || stored() ? 32 : 4)) break; // (stored ones cost nothing: a repeat visit waited 3 s for them, four a picture)
      if (sent.has(object) || !(photo ? photo.isRead(program) : ask(program))) continue;
      linked.add(program); sent.set(object, program); lookAround.add(object); tries.set(program, (tries.get(program) ?? 0) + 1);
    }
    if (pace.behind() || !(spare || phase.programs) || (rests && photo && !listed())) return; // (a start that waits for them only: a stop in the menu does not show)
    for (const { object, program } of list) {
      if (sent.size >= Math.min(32, Math.max(1, pace.stats.allowance))) break;
      if (sent.has(object) || !(photo ? photo.isRead(program) : read.has(program) || (phase.programs && ask(program)))) continue; // (the primer reads it first)
      sent.set(object, program); lookAround.add(object); went.set(program, (went.get(program) ?? 0) + 1);
      if (slowLog && went.get(program) === MENU_TRIES) (stats.gaveUp ??= []).push(`${object.parent?.name}/${object.name}:${object.material?.name || object.material?.type}`);
    }
  }
  /** One draw into a single pixel, for the program only. The object's real draw comes later, through the gates. */
  function drawForProgram(cam, sc, geometry, material, object, group) {
    // (a stand-in's paint can have another object's program at hand: its own is known when it is drawn)
    const staged = object.parent === stage, program = staged ? sent.get(object) : props.get(material).currentProgram;
    if (staged ? undrawnOf(material)?.length === 0 : program !== sent.get(object) || drawn.has(program)) return;
    if (photo) { if (!photo.isRead(program)) return; } // (the pace is asked in the draw: behind-photo.mjs)
    else if (tries.has(program)) pace.note(); else if (!pace.may()) return;
    const goes = (p) => { readProgram(p); read.add(p); linked.add(p); drawn.add(p); fresh.delete(p); pending.delete(p); };
    if (!photo && !staged) goes(program);
    const box = renderer.getRenderTarget()?.scissor ?? renderer.getScissor(corner), k = renderer.getRenderTarget() ? 1 : renderer.getPixelRatio();
    const was = renderer.getRenderTarget() ? renderer.getRenderTarget().scissorTest : renderer.getScissorTest();
    gl.enable(gl.SCISSOR_TEST); gl.scissor(0, 0, 1, 1);
    renderer.__fcProgramOnly = phase.aside = true; // (look-around.js: the object itself is not ready by this)
    const go = () => withStandIns(material, () => direct.call(renderer, cam, sc, geometry, material, object, group));
    let done = true;
    try { if (photo) done = photo.draw(tries.has(program) ? 'needed' : 'aside', go); else go(); } finally { renderer.__fcProgramOnly = phase.aside = false; }
    if (photo ? done : staged) { const own = props.get(material).currentProgram; if (own) { if (photo) read.add(own); goes(own); } }
    if (done) stats.menuDraws = (stats.menuDraws ?? 0) + 1;
    renderer.state.useProgram(null); // (else a real draw of this material right after it keeps the stand-ins)
    if (!was) gl.disable(gl.SCISSOR_TEST);
    gl.scissor(Math.round(box.x * k), Math.round(box.y * k), Math.round(box.z * k), Math.round(box.w * k));
  }
  // What is drawn soon and nobody sees yet (soon-programs.mjs): a stand-in of three points in the same paint is put on a stage that
  // only the picture itself shows, and is drawn into a single pixel for its program, a few a picture as the pace allows.
  const stage = new Group(), standIns = new Map(); // stand-in -> pictures it was sent out in
  stage.name = 'air-perf:soon'; stage.visible = false;
  let paintsMet = new WeakMap(), lookedAt = 0, stageOff = false;
  let search = null; // (a look through the scene that goes on in the next picture)
  const shapes = new Map(); // (three points of each shape that is on the stage)
  const render = renderer.render;
  renderer.render = function (sc, cam) {
    const was = drawing, staged = sc === stage.parent && standIns.size > 0;
    drawing = sc; stage.visible = staged;
    // (one that cannot be drawn must not stop the pictures: the drive then makes these programs, as it did before)
    try { return render.call(this, sc, cam); } catch (error) { if (staged) { stageOff = true; clearStage(); stats.soonError = String(error?.stack ?? error).slice(0, 600); } throw error; } finally { drawing = was; stage.visible = false; }
  };
  const clearStage = () => { standIns.clear(); stage.clear(); shapes.clear(); search = null; phase.soon?.clear(); };
  const metresToWay = (o) => {
    if (o.frustumCulled === false) return 0; // (it says that it may be anywhere: the cars of the race, an effect)
    const bounds = o.boundingSphere ?? o.geometry?.boundingSphere;
    if (!bounds) return toWay(o.matrixWorld.elements[12], o.matrixWorld.elements[14]);
    ball.copy(bounds).applyMatrix4(o.matrixWorld);
    return toWay(ball.center.x, ball.center.z) - ball.radius * HIDDEN_LARGE;
  };
  /** The programs of a paint (one for each kind of object that wears it) that no draw has used yet; null: none is made yet. */
  const undrawnOf = (material) => {
    const programs = props.get(material).programs;
    if (!programs?.size) return null;
    const out = [];
    for (const program of programs.values()) if (!drawn.has(program)) out.push(program);
    return out;
  };
  function lookForSoon() {
    const t0 = performance.now();
    if (stage.parent !== scene) scene.add(stage);
    const added = [], take = (o, material) => { const twin = standInFor(o, material, shapes); twin.visible = false; standIns.set(twin, 0); stage.add(twin); added.push(twin); };
    for (const o of phase.soon ?? []) for (const material of [o.material].flat()) take(o, material);
    phase.soon?.clear();
    search ??= unseenPaints(scene, { met: paintsMet, away: metresToWay, skip: stage, rest: SOON_READ });
    while (added.length < SOON_AT_ONCE) {
      const { value, done } = search.next();
      if (done) { search = null; lookedAt = t0; }
      if (!value) break;
      take(...value);
    }
    const t1 = performance.now();
    if (added.length) compileNow(added);
    const soon = stats.soon ??= { left: 0, met: 0, drawn: 0, looks: 0, lookMs: 0, compileMs: 0 };
    soon.met += added.length; soon.looks++; soon.lookMs += Math.round(t1 - t0); soon.compileMs += Math.round(performance.now() - t1);
  }
  function soonOut() {
    if (stageOff) return;
    if (standIns.size < 2 * SOON_AT_ONCE && (search || performance.now() - lookedAt > SOON_LOOK_MS)) lookForSoon();
    const most = Math.min(32, Math.max(1, pace.stats.allowance)), behind = pace.behind(), goes = new Set(); // (one stand-in a program: most paints share theirs)
    for (const [twin, times] of standIns) {
      twin.visible = false;
      const left = undrawnOf(twin.material);
      if (left?.length === 0 || times > SOON_TRIES) {
        if (times >= 1 && times <= SOON_TRIES) stats.soon.drawn++;
        standIns.delete(twin); stage.remove(twin);
        continue;
      }
      if (left?.some((program) => goes.has(program))) continue;
      if (links) for (const program of left ?? []) want(program, 2);
      if (left === null || behind || sent.size >= most || !left.every((program) => read.has(program) || ask(program))) { standIns.set(twin, times + .1); continue; }
      standIns.set(twin, times + 1);
      for (const program of left) goes.add(program);
      sent.set(twin, left[0]); lookAround.add(twin); twin.visible = true;
    }
    stats.soon.left = standIns.size;
  }
  /** While the race counts: is there a program along the way that is not made yet? (The start's list has them: a race draws the same ones each time.) */
  stats.waitsSoon = () => picker !== null && !listed() && phase.ahead === true && !stageOff && (!stats.soon || search !== null || standIns.size > 0 || Boolean(phase.soon?.size));
  /** look-around.js, before every other hook: true when the draw was only for the program. */
  renderer.__fcMenuDraw = (cam, sc, geometry, material, object, group) => {
    if (sent.size === 0 || sc === null || sc !== scene || !sent.has(object)) return false;
    // (in view after all: it goes the usual way, with its own pictures)
    if (object.parent !== stage && inView(cam, object)) return false;
    drawForProgram(cam, sc, geometry, material, object, group);
    return true;
  };
  /** Behind the photo, in the game's own scene and its shadow map: drawn with a program that is ready, or left out. */
  function drawBehindPhoto(cam, sc, geometry, material, object, group) {
    const view = sc !== null, firsts = photo.stats.drawn;
    if (view) { if (sc !== scene || cam !== camera) { scene = sc; camera = cam; } pictures++; }
    if (view && !looks.may(object)) { stats.skipped++; return; }
    shown.object = object; shown.material = material;
    const draw = () => photo.draw(view ? 'view' : 'shadow', () => links.making(() => direct.call(renderer, cam, sc, geometry, material, object, group)));
    if (!(view ? looks.draw(object, draw) : draw())) {
      stats.skipped++; pace.hold();
      const program = props.get(material).currentProgram;
      if (program && waits(program)) want(program, !view || misses(object, material) ? 0 : 1); // (the photo waits for the shadows too)
      return;
    }
    if (photo.stats.drawn === firsts) return;
    if (view) drawn.add(props.get(material).currentProgram);
    // (the first few tell what one costs here: nothing on a later visit. This is the only question that waits. The list's own draws tell it too)
    if (!listed() && probes.length < PROBES) { const t0 = performance.now(); gl.getError(); probes.push(performance.now() - t0); if (probes.length === PROBES) pace.guess(Math.max(0.1, probes.sort((a, b) => a - b)[PROBES >> 1])); }
  }
  const probes = [], looks = createFirstLooks({ off: isAnswered });
  /** Once a frame while the photo is up. When it goes, the programs answer for themselves again, and the gate goes on as in a drive. */
  function photoFrame() {
    if (pictures !== photoPictures) { photoPictures = pictures; photo.picture(); looks.picture(); }
    if (photoUp()) {
      const idle = pace.made();
      if (idle) awaited = false;
      if (listed()) { if (photo.stats.drawn > photoDrawn) made.after(photo.stats.drawn - photoDrawn); photoDrawn = photo.stats.drawn; } else if (idle) photo.readAhead(PHOTO_READ_MS);
      linkMore(idle, atOnce());
      return;
    }
    const open = [];
    for (const p of renderer.info.programs) if (photo.isRead(p)) { read.add(p); linked.add(p); } else open.push(p);
    watch.tell(stored());
    photo.end(); photo = null;
    for (const p of open) later.watch(p);
    if (made) { listRests(true); setTimeout(() => made.clear(), KEEP_MADE_MS); }
  }
  let photoPictures = 0, photoDrawn = 0; // (the pictures so far, and the programs that they drew)
  /** First uses have had their time in this frame (in play: also when the frame has none left for them, ready.js createPurse). */
  const noTimeFor = (settling) => {
    const left = (settling ? SETTLE_FIRST_USE_MS * settleShare() : FIRST_USE_MS * (phase.stretch ?? 1)) - firstUseMs;
    return left <= 0 || (!settling && !(phase.room('programs', left) > 0));
  };
  /** main.js: would a picture bring something that the last one left out? (null: nothing is left out behind a photo now, or this is Safari's engine: main.js
   *  draws in every frame there while the view lacks something) */
  phase.picture = () => photo && live ? (listed() || pace.made()) && (photo.ready() || sent.size > 0 || looks.left) : null;
  /** main.js: does the chip still make the new programs of the last picture? */
  phase.chipMakes = () => unlisted() && !pace.made();
  // In a drive, what is never culled waits for a new program like the rest: the trees of the Panhandle and the things in the
  // parks are such sets, and all their programs came in the one frame that reached them (his Mac, Oak St into the park, 658 ms).
  // The player's car and separate passes draw immediately. ?freePass=1 disables this drive pacing.
  const pacedDrive = Boolean(pace) && new URLSearchParams(globalThis.location?.search ?? '').get('freePass') !== '1';
  let driving = false;
  const COMPILES_IN_DRIVE = 8; // objects a frame
  const isMine = (object) => {
    const mine = phase.mine?.();
    if (mine) for (let o = object; o; o = o.parent) if (o === mine) return true;
    return false;
  };
  const waitsToo = (sc, material, object) => {
    // (behind the start menu too, before the press: the bushes of the parks came in one picture there, and it took 0.25 s)
    if (!(driving || (pacedDrive && !isAnswered())) || sc !== scene) return false;
    const program = props.get(material).currentProgram;
    return (program === undefined || !drawn.has(program)) && !isMine(object);
  };
  // After one long stop everything that waits is over its limit together: in a drive one a frame is drawn all the same.
  let forced = 0;
  const mayForce = (object, material) => !driving || rank(object, material) === 0 || forced++ === 0;
  const first = (p) => {
    readProgram(p);
    read.add(p); linked.add(p); drawn.add(p);
    fresh.delete(p); pending.delete(p);
  };
  const timing = { isDrawn: (p) => drawn.has(p), ready: isReady, may: () => pace.may(), first };
  // The mirrors draw into a target of their own and need other programs for it (mirror-first-draws.mjs).
  const mirrors = pacedDrive ? createMirrorGate({
    ...timing,
    compile(object, target, side) {
      const paint = object.material;
      if (!paint || Array.isArray(paint)) return null;
      const material = props.get(paint);
      if (!material.currentProgram || !scene || !camera) return undefined;
      const was = renderer.getRenderTarget(), record = { ...material }, originalSide = paint.side;
      try {
        // Three restores DoubleSide after drawing. Compiling both here would
        // leave its front program current even for a queued back-face pass.
        paint.side = side;
        renderer.setRenderTarget(target);
        stand.list = [object];
        renderer.compile(stand, camera, scene);
        return material.currentProgram;
      }
      catch { return null; }
      finally {
        paint.side = originalSide;
        stand.list = [];
        renderer.setRenderTarget(was);
        Object.assign(material, record);
      }
    },
  }) : null;
  if (mirrors) stats.mirrors = mirrors.stats;
  // A material that changes in view keeps its old program until the new one is made (changed-materials.mjs).
  const changes = pacedDrive ? createChanges({
    props: (m) => props.get(m), ...timing,
    compile(object, material) {
      if (!scene || !camera) return null;
      try { stand.list = [object]; renderer.compile(stand, camera, scene); return props.get(material).currentProgram; }
      catch { return null; }
      finally { stand.list = []; }
    },
  }) : null;
  if (changes) stats.changes = changes.stats;
  // What shows both sides and is see-through has two programs (two-sides.mjs).
  const sides = pacedDrive ? createSidesGate({
    programsOf: (m) => props.get(m).programs?.values() ?? [], ...timing,
  }) : null;
  if (sides) stats.sides = sides.stats;
  renderer.renderBufferDirect = function (cam, sc, geometry, material, object, group) {
    if (photo && live && material && (sc === null || sc.isScene) && drawing !== null && drawing === phase.view?.scene && !renderer.debug.checkShaderErrors) return drawBehindPhoto(cam, sc, geometry, material, object, group);
    // At a new location a mirror can be the first pass. Wait for the main
    // camera before ranking its objects or asking for their programs.
    if (mirrors && live && cam.userData?.mirror && sc !== null && sc !== scene && !renderer.debug.checkShaderErrors) return;
    if (live && sc !== null && sc === scene && material && !renderer.debug.checkShaderErrors) {
      if (mirrors && cam.userData?.mirror) {
        if (driving) {
          if (!mirrors.lets(object, material, renderer.getRenderTarget())) return;
          return direct.call(this, cam, sc, geometry, material, object, group);
        }
        const had = props.get(material).currentProgram;
        if (had && drawn.has(had)) {
          direct.call(this, cam, sc, geometry, material, object, group);
          const program = props.get(material).currentProgram;
          if (program) drawn.add(program);
          mirrors.drew(object, material);
          return;
        }
      }
      if (driving && props.get(material).currentProgram && !isMine(object)) {
        changes.before(object, material);
        if (!sides.lets(material)) { stats.skipped++; return; }
      }
    }
    if (live && sc !== null && sc.isScene && material && !renderer.debug.checkShaderErrors
      && (!goesFree(object) || waitsToo(sc, material, object))) {
      // The mirror sees different lights. It cannot supply the main camera for the next compile.
      if ((sc !== scene || cam !== camera) && !(mirrors && cam.userData?.mirror)) { scene = sc; camera = cam; }
      pictures++;
      const program = props.get(material).currentProgram;
      const settling = phase.settling || earlyUntil !== 0; // (the early start is a wait for the city too)
      const maxWait = settling ? (pace ? PACED_WAIT_MS : earlyUntil ? EARLY_WAIT_MS : MAX_WAIT_MS) : PLAY_MAX_WAIT_MS;
      if (program === undefined) {
        // (a material the compile did not take up is drawn after the wait all the same)
        const first = unseen.get(material);
        if (first === undefined) unseen.set(material, performance.now());
        if (first === undefined || performance.now() - first < maxWait || !mayForce(object, material)) { queue.add(object); stats.skipped++; return; }
        stats.timedOut++;
      }
      // (no pace: its turn has not come yet. Now it goes before those that nobody misses)
      else if (alone && links.waits(program)) { want(program, rank(object, material)); pending.set(program, performance.now()); if (!photoUp()) fresh.add(program); stats.skipped++; return; }
      // (early first frame) a program something else began to compile, the start's warm-up above all
      if (program !== undefined && !met.has(program)) {
        met.add(program); stats.met++;
        if (!isReady(program)) { pending.set(program, performance.now()); fresh.add(program); stats.waited++; }
      }
      const since = pending.get(program);
      if (since !== undefined) {
        if (isReady(program) || (pace && rank(object, material) === 0 && ask(program))) pending.delete(program);
        else if (performance.now() - since < maxWait || !mayForce(object, material)) {
          stats.skipped++;
          if (pace && !drawn.has(program)) {
            const r = rank(object, material);
            readAhead.awaits(program, r);
            if (links) want(program, r);
            // (it could not even be asked, because less important programs kept the graphics process busy: those wait now)
            if (!mayAsk() && r < rankHeld) rankHeld = r;
          }
          return;
        } else { pending.delete(program); stats.timedOut++; }
      }
      // (air-perf 4) the first draw of a program the gate compiled: a few per frame
      const isFresh = program !== undefined && fresh.has(program);
      if (isFresh && !(pace && rank(object, material) === 0) && noTimeFor(settling)) { stats.skipped++; stats.firstUseWaits++; return; }
      if (pace && program !== undefined && !drawn.has(program)) {
        const r = rank(object, material);
        const holdBack = () => { stats.skipped++; readAhead.awaits(program, r); if (r < rankHeld) rankHeld = r; };
        // (what matters more was held back in the last frame: it goes first)
        if (r === 0) {
          readProgram(program);
          pace.note(); drawn.add(program); read.add(program); linked.add(program); fresh.delete(program);
          return direct.call(this, cam, sc, geometry, material, object, group);
        }
        if (r > rankNow && !pace.impatient()) { holdBack(); pace.hold(); return; }
        if (!read.has(program)) {
          if (!pace.clear() && !pace.impatient()) { holdBack(); pace.hold(); return; }
          const t0 = performance.now();
          readProgram(program); read.add(program);
          firstUseMs += performance.now() - t0;
        }
        if (!pace.may()) { holdBack(); return; }
        drawn.add(program);
        if (slowLog) (stats.firstDraws ??= []).push([Math.round(performance.now()), document.body.classList.contains('playing') ? 'drive' : 'menu', object.name || object.parent?.name, material.name || material.type]);
      }
      if (isFresh) {
        fresh.delete(program);
        const t0 = performance.now();
        const out = direct.call(this, cam, sc, geometry, material, object, group);
        firstUseMs += performance.now() - t0;
        phase.spend?.(performance.now() - t0);
        stats.firstUses++;
        return out;
      }
    }
    // (drawn without the gate: an object without a view test, the player's car while the menu warms it up)
    else if (pace && live && sc !== null && sc.isScene && material) {
      const program = props.get(material).currentProgram;
      if (program !== undefined && !drawn.has(program)) { drawn.add(program); read.add(program); linked.add(program); pending.delete(program); pace.note(); }
    }
    // (early first frame) the shadow pass: a depth program is compiled on its first draw, a few a frame
    if (earlyUntil && sc === null && material && props.get(material).currentProgram === undefined) {
      if (performance.now() > earlyUntil) earlyUntil = 0;
      else if (depthMs >= EARLY_DEPTH_MS) { stats.depthSkipped++; depthLeft = true; return; }
      else {
        const t0 = performance.now();
        const out = direct.call(this, cam, sc, geometry, material, object, group);
        depthMs += performance.now() - t0;
        return out;
      }
    }
    // (the shadow pass of a drive)
    if (pace && live && sc === null && material && !phase.settling && !renderer.debug.checkShaderErrors && shadows.isNew(material, object)) {
      if (!shadows.may(pace.clear() || pace.impatient())) { stats.shadowsHeld = (stats.shadowsHeld ?? 0) + 1; pace.hold(); return; }
      const programs = renderer.info.programs?.length ?? 0, firsts = later?.stats.drawn;
      let out;
      const draw = () => { out = direct.call(this, cam, sc, geometry, material, object, group); };
      if (!later) draw();
      else if (!later.draw('shadow', () => links.making(draw))) {
        stats.shadowsHeld = (stats.shadowsHeld ?? 0) + 1; pace.hold();
        const program = props.get(material).currentProgram;
        if (program && waits(program)) want(program, 0);
        return;
      }
      const madeOne = later ? later.stats.drawn > firsts : (renderer.info.programs?.length ?? 0) > programs;
      shadows.drawn(material, object, madeOne);
      if (madeOne) pace.note();
      return out;
    }
    if (!slowLog) return direct.call(this, cam, sc, geometry, material, object, group);
    // (?gateLog=1: every draw that took over 8 ms, with why the gate let it through)
    const had = material ? props.get(material).currentProgram : undefined;
    const t0 = performance.now();
    const out = direct.call(this, cam, sc, geometry, material, object, group);
    const ms = performance.now() - t0;
    if (ms > 8 && slowLog.length < 400) {
      const why = !live ? 'not-live' : sc === null || !sc.isScene ? 'pass' : object.frustumCulled === false ? 'unculled' : had === undefined ? 'timeout-new' : had !== props.get(material).currentProgram ? 'variant' : 'timeout-or-other';
      let path = object.name || object.type; for (let p = object.parent, i = 0; p && i < 3; p = p.parent, i++) path = (p.name || p.type) + '/' + path;
      let diff = '';
      if (why === 'variant' && (stats.diffs = (stats.diffs ?? 0) + 1) <= 12) {
        const a = String(had.cacheKey).split(','), b = String(props.get(material).currentProgram.cacheKey).split(',');
        const d = []; for (let i = 0; i < Math.max(a.length, b.length) && d.length < 6; i++) if (a[i] !== b[i]) d.push(i + ':' + String(a[i]).slice(0, 40) + '>' + String(b[i]).slice(0, 40));
        diff = a.length + '/' + b.length + ' ' + d.join(' | ');
      }
      slowLog.push([Math.round(t0), Math.round(ms), why, path, material?.type + ':' + (material?.name || ''), sc?.isScene ? 'scene' : sc === null ? 'null' : sc?.type, diff]);
    }
    return out;
  };
  if (slowLog) stats.lightCensus = () => { // (?gateLog=1: the scene's visible lights by type, and its programs)
    const c = {}; scene?.traverseVisible((o) => { if (o.isLight) { c[o.type] = (c[o.type] ?? 0) + 1; if (o.isSpotLight) (c.spots ??= []).push((o.parent?.parent?.parent?.name || '') + '/' + (o.parent?.parent?.name || '') + '/' + (o.parent?.name || '') + ':' + o.intensity); } });
    c.programs = renderer.info.programs?.length; return c; };
  const stand = { list: [], traverse(f) { for (const o of this.list) f(o); }, traverseVisible(f) { for (const o of this.list) f(o); } };
  function flush() {
    requestAnimationFrame(flush);
    firstUseMs = 0;
    forced = 0;
    depthMs = 0;
    shadows.picture();
    asker.frame();
    if (live && pace) { const n = renderer.info.programs?.length ?? 0; pace.frame(n > programsBefore); programsBefore = n; readAhead.frame(!photo && phase.settling && pace.clear()); }
    if (live && !photo && pace && later) { later.picture(); if (pace.clear()) later.readAhead(SHADOW_READ_MS, undefined, []); }
    if (live && alone && pictures !== photoPictures) { photoPictures = pictures; begun = 0; later.picture(); }
    const playing = document.body?.classList.contains('playing') === true;
    if (live && photo) photoFrame();
    else if (live && alone) links.turn(playing && !phase.settling ? { restMs: DRIVE_REST_MS, readMs: FIRST_USE_MS, drive: true } : { restMs: ROW_REST_MS });
    else if (live && links) linkMore(pace.clear(), playing ? MOST_IN_PLAY : atOnce());
    rankNow = rankHeld; rankHeld = 2;
    starting = startWindow(playing, performance.now());
    driving = pacedDrive && playing && !photo && !phase.settling;
    if (driving) { mirrors.frame(); changes.frame(); }
    // (behind the loading picture the player was put in another part of the city: what is new there is waited for as at the start)
    if (place !== phase.place) { place = phase.place; elsewhere = true; cityWaited = cityMet = false; leftOver = createLeftOver(); paintsMet = new WeakMap(); search = null; stats.soon = undefined; }
    if (phase.settling) cityWaited = true; else if (cityWaited) cityMet = true;
    stats.stored = stored();
    if (prime && !playing && !renderer.debug.checkShaderErrors) {
      if (scene && (!phase.settling || phase.programs) && earlyUntil === 0) { if (ahead.length) compileNow(ahead.splice(0)); stats.late += compileLate(scene); }
      if (!photo && (!pace || pace.clear())) stats.primed += prime(alone ? renderer.info.programs.filter((p) => !links.waits(p)) : renderer.info.programs ?? []);
      for (const picture of bodyPictures) { bodyPictures.delete(picture); try { renderer.initTexture(picture); } catch { /* sent by its first draw */ } break; }
      if (picker && scene) { sendOut(); if (phase.ahead && !listed()) soonOut(); }
    } else if (playing) {
      if (sent.size) callBack();
      if (phase.ahead && !listed() && picker && scene && !renderer.debug.checkShaderErrors) soonOut();
      else if (standIns.size || phase.soon?.size) clearStage();
      bodyPictures.clear();
      ahead.length = 0;
    }
    stats.asked = asker.asked();
    // The early phase ends when nothing waits (no program, no depth draw held back last frame), or at its limit.
    settlePending(pending, { isReady, now: performance.now(), maxMs: PENDING_MAX_MS, most: 0 }); // (the released ones only)
    const depthWaits = depthLeft; depthLeft = false;
    if (earlyUntil && (performance.now() > earlyUntil || (stats.early.frames++ > 2 && !queue.size && !pending.size && !depthWaits))) { earlyUntil = 0; stats.early.ms = Math.round(performance.now() - stats.early.at); }
    if (!queue.size || !scene) return;
    // During a drive, limit work even when dozens of objects reach the queue at once.
    const limit = driving ? COMPILES_IN_DRIVE : Infinity;
    for (const object of queue) {
      stand.list.push(object);
      queue.delete(object);
      if (stand.list.length >= limit) break;
    }
    for (const p of renderer.info.programs ?? []) known.add(p); // (what exists before this compile is not new)
    let materials = null;
    try { materials = renderer.compile(stand, camera, scene); } catch { materials = null; }
    stand.list = [];
    const now = performance.now();
    if (materials) for (const m of materials) {
      stats.compiled++;
      if (photo) continue; // (behind-photo.mjs knows them)
      const p = props.get(m).currentProgram;
      if (p && !known.has(p)) fresh.add(p);
      if (p && !isReady(p)) { pending.set(p, now); stats.waited++; }
    }
  }
  /** Objects and programs the gate still holds back (air-perf/ready.js). */
  stats.busy = () => {
    // (a program whose object is not drawn again would wait here for ever: the linked ones leave, a few per call)
    settlePending(pending, { isReady, now: performance.now(), maxMs: PENDING_MAX_MS });
    return queue.size + pending.size + (cityMet || document.body?.classList.contains('playing') ? 0 : essentials.filter((f) => !drawn.has(f.program)).length);
  };
  /** Of those, what a start waits for although it is not in view: what a drive cannot begin without. (What the view lacks: look-around.js createLeftOut.)
   *  And until the chip has made what the last picture needed: it counts as drawn once it is sent, and the game would stand still for it in front of the player. */
  stats.busyNear = () => (cityMet || document.body?.classList.contains('playing') ? 0 : essentials.filter((f) => !drawn.has(f.program)).length) + ((photo ?? (alone && photoUp() ? later : null))?.lacksShadows() ? 1 : 0) + (awaited && phase.chipMakes() ? 1 : 0);
  /** Behind the photo of a first visit: are programs still made, and not only fetched from the browser's store? */
  stats.makes = () => live && photo !== null && !stored();
  let rests = false, allMade = false; // (nothing of the list is drawn now. All of it was made once)
  /** The photo goes in a moment, or has gone: a draw for the list would be a stop, and what is left of it is only linked. */
  function listRests(on) { if (on === rests) return; if (on && !made?.left) allMade = true; rests = on; made?.rests(on); }
  /** Programs of the start's list that the photo still waits for; `all`: and the others. (When all of it was made, for none: one that a part of the
   *  city asks for after that has nobody who sends it while the list rests. The photo stood nine seconds for it, and without an end in front of the start menu.) */
  stats.madeLeft = (all) => (allMade ? 0 : (all ? made?.left : made?.awaited) ?? 0);
  /** Does the photo go in a moment? False: something else has come before that, and the work goes on behind it. */
  stats.madeRests = (on) => { if (photo) listRests(on); };
  /** Programs that a picture used for the first time (governor.js). */
  stats.programsDrawn = () => (pace?.stats.firsts ?? drawn.count) + (made?.stats.drawn ?? 0);
  let leftOver = createLeftOver();
  /** The last thing a start waits for (governor.js; otherReason: something else is on the way). */
  stats.leftOver = (otherReason) => {
    // (a race whose way is known makes what stands along it while it counts: first-stretch.mjs)
    if (cityMet || phase.way) return phase.programs = false;
    if (otherReason) leftOver.pause();
    return phase.programs = !otherReason && picker !== null && live && document.body?.classList.contains('playing') !== true
      && leftOver.ask(stats.menuLeft ?? 0, !stored(), pace.stats.firsts);
  };
  const start = () => {
    if (live) return;
    live = stats.on = true;
    made?.follow(makeMore);
    requestAnimationFrame(flush);
  };
  // from the first frame of the start (openShaderGate), or else from the moment the menu is playable
  if (new URLSearchParams(location.search).get('earlyFrame') !== '0') open = () => {
    open = null;
    if (live) return;
    stats.early = { at: Math.round(performance.now()), frames: 0, ms: null };
    stats.depthSkipped = 0;
    earlyUntil = performance.now() + EARLY_MAX_MS;
    start();
  };
  if (document.body.classList.contains('city-ready')) start();
  else new MutationObserver((_, obs) => { if (document.body.classList.contains('city-ready')) { obs.disconnect(); start(); } })
    .observe(document.body, { attributes: true, attributeFilter: ['class'] });
  return stats;
}
