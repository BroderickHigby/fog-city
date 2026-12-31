// Is the city round the player built? (air-perf 4, 2026-12-02)
//
// The start menu is playable some seconds before the start area is complete: tiles, far cells, the queued
// districts, landmark models, their textures and their shader programs keep arriving (about 5 s more at CPU
// x1 and 15 s at x3). A drive that begins in that time runs at a few frames a second. A race start moves
// the player to the grid of the nearest course, where nothing is built yet. So:
//   - `phase.settling` is true while the game waits for the city (the menu before the city is complete, the
//     loading picture: ../menu-starts/curtain.mjs). The budgets that spread work over frames (texture uploads, far cells,
//     queued districts, first use of a shader program) are wide then, so the wait is short. In play they
//     are narrow, so a frame stays short.
//   - createReadiness({ busy }) says when nothing is arriving: busy() returns a short reason or null, and
//     the city counts as ready once busy() has been null for QUIET_MS.
//   - createStartHold({ ready, now }) keeps a start that was pressed early: ask(choice) is true when the
//     start may happen now; else the choice is kept, and take() hands it back when the city is ready or
//     after MAX_HOLD_MS (the game never waits for ever on one file).
// Off with ?readyHold=0, ?trailer=, ?quality=cinema, ?perf and review cameras (see readyHoldAllowed).
import { pageQuality } from '../load-time/quality.js';

export const QUIET_MS = 150;
/** Reasons that the pictures themselves bring to an end: nothing new arrives with them, so the quiet time goes on. */
const OWN = new Set(['shaders', 'view', 'programs']);
export const MAX_HOLD_MS = 25000;

/** The one switch the budgets read (texture-gate.js, shader-gate.js, start-queue.js, src/render/far-layer.ts).
 *  `built`: the near city stands, and only its pictures and programs may still be on their way (main.js; unknown before the first look).
 *  `place` counts how often the player was put in another part of the city behind the loading picture (main.js). */
export const phase = (globalThis.__fcAirPhase ??= { settling: false, scale: 1, place: 0 });
/** How much of a settle budget a frame may spend. phase.share (main.js): half of it while the game loads behind the start menu, which answers its
 *  visitor between two frames; the whole of it from the press on. (phase.draws: this frame draws a picture there, so it builds nothing.
 *  phase.sends: so many pictures have gone to the graphics process; phase.sendsAgainAt: before that moment none goes there, ready-made.mjs.) */
export const settleShare = (of = phase) => (of.scale ?? 1) * (of.share ?? 1);
export const MENU_SHARE = 0.5;
// (?buildSteps=0, for measurements: a district or a street tile is built in one go, as before 2026-12-24)
if (new URLSearchParams(globalThis.location?.search ?? '').get('buildSteps') === '0') phase.whole = true;
// (?settleScale=x scales every settle budget, for runs that weigh a smooth menu against a short wait)
{
  const s = Number(typeof location === 'undefined' ? NaN : new URLSearchParams(location.search).get('settleScale'));
  if (Number.isFinite(s) && s > 0) phase.scale = s;
}

// Slow frames (2026-12-04). In play the budgets above are a few milliseconds a frame, sized for a frame of
// 16 to 33 ms. On a machine that draws a frame in 300 ms the same few milliseconds are nothing next to the
// frame, and the distant city arrives one small piece per slow frame: minutes for what a fast machine
// loads in seconds (the software-rendered release check went from 28 s to 125 s). So the play budgets
// keep their share of the frame: phase.stretch is how many times longer than STRETCH_BASE_MS the frame's
// own drawing takes, 1 on any machine at 30 frames a second or better (nothing changes there).
//   - Drawing time is the frame interval less what the budgets themselves spent (phase.spend(ms)), so a
//     wider budget does not make the next one wider still. The interval is taken by the clock: the time that the browser
//     gives a frame can lie before the last one's loading work, and that picture seemed to have taken no time at all.
//   - It is the least of the last STRETCH_FRAMES frames: one long frame does not widen anything.
// Off with ?loadStretch=0.
export const STRETCH_BASE_MS = 33;
export const STRETCH_MAX = 16;
export const STRETCH_FRAMES = 8;
export function createStretch({ baseMs = STRETCH_BASE_MS, max = STRETCH_MAX, frames = STRETCH_FRAMES } = {}) {
  const recent = [];
  let spent = 0;
  return {
    /** Loading work done inside a play budget since the last frame (ms). */
    spend(ms) { if (ms > 0) spent += ms; },
    /** What a frame's own drawing takes now (ms): the middle one of the last three, so one long frame does not count. */
    drawMs() { return recent.length < 3 ? 0 : recent.slice(-3).sort((a, b) => a - b)[1]; },
    /** Once per frame, with the time since the last frame (ms). Returns the stretch for the next frame. */
    frame(intervalMs) {
      const draw = Math.max(0, intervalMs - spent);
      spent = 0;
      recent.push(draw);
      if (recent.length > frames) recent.shift();
      if (recent.length < frames) return 1;
      return Math.min(max, Math.max(1, Math.min(...recent) / baseMs));
    },
  };
}
// One purse (2026-12-25). In play eight kinds of work load the city, each with a few milliseconds of every frame of
// its own: pictures 4, streets 3, street detail 2, first use of a program 3, far cells 3, lawns 4, the rest of the
// city 4, and one whole model. Each is small alone. In the first half minute of a drive all of them have work, and together
// they took more than a frame has: 16 to 35 pictures a second for 25 seconds, on a computer that draws 60 after that.
// So in play they share one time, and it is what the frame has left:
//   - take(name, ms) is how long this kind of work may go on now, never more than is left. 0: not in this frame.
//   - The room of a frame is the rest of the time until the display shows the next picture: with a frame's own work of
//     9 ms, 6 ms of a sixtieth of a second. Where not even LEAST_MS are left there, the picture misses that time with or
//     without the work, so the room is what is left until the one after it.
//   - A slow computer (phase.stretch over 1) gets SLOWER_MS more for each 33 ms that its picture takes longer: a quarter to a
//     third of the time, nearly what all of them had together. Its frames do not get shorter by loading less, and
//     with little time the rest of the city would come after minutes.
//   - Who asked and got nothing waits its turn: half of the next frame is kept for the one that has waited longest.
//     What the player is about to drive through waits a half or a third as long as the rest (SOONER).
//   - A long piece (a model, a step that cannot be cut) is paid back: the next frames load less, DEBT_FRAMES of them at most.
//   - A frame that comes late all the same (the graphics process has too much to read) makes the room smaller for a while.
// While the game waits for the city, on the menu, behind the open map and on a computer that needs a quarter of a second
// for a picture each keeps the time of its own, as before. Off with ?share=0.
export const DISPLAY_MS = 1000 / 60;
/** A computer that needs this long for a picture (ms) has no purse: each kind of work keeps its own time, the start queue a longer one (start-queue.js). */
export const SLOW_DRAW_MS = 250;
/** The part of the time between two pictures that may be full, the least and the most time for loading, and the smallest piece (ms). */
export const FILL = 0.9, LEAST_MS = 3, MOST_MS = 12, SMALLEST_MS = 0.3;
export const DEBT_FRAMES = 4;
export const SLOWER_MS = 20;
export const SOONER = { streets: 3, programs: 3, pictures: 2, 'street detail': 2 };
/** A frame's own work is judged by this many frames: the fourth longest, so three long ones change nothing. */
export const OWN_FRAMES = 24;
export function createPurse({ least = LEAST_MS, most = MOST_MS, displayMs = DISPLAY_MS } = {}) {
  const own = [], waits = new Map(), denied = new Set();
  let room = least, left = least, spent = 0, turn = null, trust = 1, usual = 0, pictures = 1;
  return {
    take(name, ms) {
      if (turn === name) turn = null;
      const have = Math.min(ms, left - (turn === null ? 0 : room / 2));
      if (have < SMALLEST_MS) { denied.add(name); return 0; }
      waits.delete(name);
      return have;
    },
    spend(ms) { if (ms > 0) { left -= ms; spent += ms; } },
    /** Once per frame, before all work: the last frame's own work, the time since it began (ms), and the stretch. */
    frame(ownMs, intervalMs, stretch = 1) {
      own.push(Math.max(0, ownMs));
      if (own.length > OWN_FRAMES) own.shift();
      const sorted = own.slice().sort((a, b) => b - a), small = least + SLOWER_MS * (stretch - 1);
      usual = sorted[Math.min(3, sorted.length >> 1)];
      if (spent > SMALLEST_MS && intervalMs > (pictures + 0.6) * displayMs) trust = Math.max(0.5, trust * 0.8);
      else trust = Math.min(1, trust + 0.01);
      pictures = Math.max(1, Math.ceil((usual + small) / (displayMs * FILL)));
      room = Math.max(small, Math.min(Math.max(most, small), pictures * displayMs * FILL - usual) * trust);
      left = room + Math.max(-DEBT_FRAMES * room, Math.min(0, left));
      spent = 0;
      // (who does not ask again has nothing to do any more)
      for (const name of waits.keys()) if (!denied.has(name)) waits.delete(name);
      for (const name of denied) waits.set(name, (waits.get(name) ?? 0) + 1);
      denied.clear();
      turn = null;
      const rank = (name) => waits.get(name) * (SOONER[name] ?? 1);
      for (const name of waits.keys()) if (turn === null || rank(name) > rank(turn)) turn = name;
      return room;
    },
    /** The start of a drive: nothing is owed. */
    reset() { left = room = least; spent = 0; trust = 1; turn = null; waits.clear(); denied.clear(); },
    info: () => ({ room, left, own: usual, pictures, trust, waits: Object.fromEntries(waits) }),
  };
}

phase.stretch = 1;
phase.drawMs = 0; // (createStretch drawMs: the start queue's budget for the rest of the city)
phase.spend = () => {};
/** How long this kind of work may take in this frame (ms; 0: nothing now). `ms`: the time it had for itself. */
phase.room = (name, ms) => ms;
/** The open map: the streets round a chosen place are built ahead, and nobody sees the frames (city.js). */
phase.expecting = false;
/** What the game's steps after the first one took in this frame (ms, main.js): a frame that is on time has one step. */
phase.again = 0;
if (typeof requestAnimationFrame === 'function' && typeof location !== 'undefined' && new URLSearchParams(location.search).get('loadStretch') !== '0') {
  const meter = createStretch();
  const purse = new URLSearchParams(location.search).get('share') !== '0' && typeof MessageChannel === 'function' ? createPurse() : null;
  let last = 0, lastAt = 0, shared = false, began = 0, ended = 0, inside = 0, all = 0;
  phase.spend = (ms) => { meter.spend(ms); if (ms > 0) all += ms; if (shared) purse.spend(ms); };
  if (purse) {
    phase.room = (name, ms) => (shared ? purse.take(name, ms) : ms);
    phase.purse = () => ({ shared, ...purse.info() });
  }
  // (posted when a frame begins, it comes when the frame is drawn, before the work that follows it: between them is the frame's work)
  const drawn = purse ? new MessageChannel() : null;
  if (drawn) drawn.port1.onmessage = () => { ended = performance.now(); inside = all; };
  const tick = (t) => {
    requestAnimationFrame(tick);
    const at = performance.now();
    if (last) { phase.stretch = meter.frame(at - lastAt); phase.drawMs = meter.drawMs(); }
    lastAt = at;
    if (purse) {
      const sharing = !phase.settling && !phase.whole && !phase.expecting && !(phase.drawMs > SLOW_DRAW_MS) && document.body?.classList.contains('playing') === true;
      if (sharing && !shared) purse.reset();
      shared = sharing;
      if (last) purse.frame((ended > began ? ended - began - inside : t - last - all) - phase.again, t - last, phase.stretch);
      began = performance.now(); all = 0; phase.again = 0;
      drawn.port2.postMessage(0);
    }
    last = t;
  };
  requestAnimationFrame(tick);
}

export function readyHoldAllowed(params) {
  if (params.get('readyHold') === '0' || params.has('trailer') || pageQuality.cinema) return false;
  // (?perf: the repo's QA scripts click a start and expect it at once. ?readyHold=player keeps the hold as a player has it;
  // ?readyHold=1 waits for every part within DRIVE_NEAR_M too, so that a measurement begins with a built city)
  if (['1', 'player'].includes(params.get('readyHold'))) return true;
  for (const key of ['sight', 'photo', 'reviewCamera', 'buildingId', 'postcard', 'perf']) if (params.has(key)) return false;
  return params.get('fly') !== '1';
}

// A direct "Take the wheel" on the Ferry grid can use the same street as
// the opening race. A timed-out tile load must still use the normal hold.
export function canDriveFromGrid(params, city, car) {
  return params.get('readyHold') !== '1' && params.get('readyAll') !== '1'
    && !params.has('qa') && city.startupSurfaceReady(car.x, car.z);
}

export function createReadiness({ busy, quietMs = QUIET_MS, now = () => performance.now() }) {
  let quietSince = null, last = 'start', quiet = quietMs;
  const log = []; // (the reasons the city waited for, with the time each began: info() for runs and tests)
  return {
    /** Call once per frame. True once nothing has been arriving for quietMs, and nothing is waited for. */
    check() {
      const t = now();
      let why = null;
      try { why = busy() || null; } catch { why = null; }
      if (why !== last && log.length < 200) log.push([Math.round(t), why]);
      last = why;
      if (why && !OWN.has(why)) { quietSince = null; return false; }
      quietSince ??= t;
      return !why && t - quietSince >= quiet;
    },
    /** What the city was waiting for at the last check (null: nothing). */
    get waitingFor() { return last; },
    /** All that it needs is here: if something is still missing, the pictures and the graphics process bring it, not the page. */
    get here() { return last === null || OWN.has(last); },
    /** The reasons in the order they came, each with its start time (ms). */
    log: () => log.slice(),
    /** The wait begins again; `ms`: how long nothing may arrive this time (a jump on the map: shorter). */
    reset(ms = quietMs) { quietSince = null; quiet = ms; },
  };
}

export function createStartHold({ ready, maxMs = MAX_HOLD_MS, now = () => performance.now() }) {
  let kept = null, since = 0, forced = 0, held = 0, longest = 0;
  return {
    /** True: start now. False: the choice is kept until the city is ready. A second ask of the same choice starts at once. */
    ask(choice) {
      if (ready()) return true;
      if (kept !== null && kept === choice) { forced++; kept = null; return true; } // (pressed again: the player will not wait)
      if (kept === null) { since = now(); held++; }
      kept = choice;
      return false;
    },
    /** Once per frame: the kept choice when its start may happen now, else null. */
    take() {
      if (kept === null) return null;
      const waited = now() - since;
      if (!ready() && waited < maxMs) return null;
      longest = Math.max(longest, waited);
      const choice = kept;
      kept = null;
      return choice;
    },
    get waiting() { return kept; },
    cancel() { kept = null; },
    info() { return { held, forced, longestMs: Math.round(longest), waiting: kept }; },
  };
}
