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

export const QUIET_MS = 350;
/** Reasons that the pictures themselves bring to an end: nothing new arrives with them, so the quiet time goes on. */
const OWN = new Set(['shaders', 'view', 'programs']);
export const MAX_HOLD_MS = 25000;

/** The one switch the budgets read (texture-gate.js, shader-gate.js, start-queue.js, src/render/far-layer.ts).
 *  `place` counts how often the player was put in another part of the city behind the loading picture (main.js). */
export const phase = (globalThis.__fcAirPhase ??= { settling: false, scale: 1, place: 0 });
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
//     wider budget does not make the next one wider still.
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
phase.stretch = 1;
phase.drawMs = 0; // (createStretch drawMs: the start queue's budget for the rest of the city)
phase.spend = () => {};
if (typeof requestAnimationFrame === 'function' && typeof location !== 'undefined' && new URLSearchParams(location.search).get('loadStretch') !== '0') {
  const meter = createStretch();
  phase.spend = meter.spend;
  let last = 0;
  const tick = (t) => {
    requestAnimationFrame(tick);
    if (last) { phase.stretch = meter.frame(t - last); phase.drawMs = meter.drawMs(); }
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
      if (ready(choice)) return true;
      if (kept !== null && kept === choice) { forced++; kept = null; return true; } // (pressed again: the player will not wait)
      if (kept === null) { since = now(); held++; }
      kept = choice;
      return false;
    },
    /** Once per frame: the kept choice when its start may happen now, else null. */
    take() {
      if (kept === null) return null;
      const waited = now() - since;
      if (!ready(kept) && waited < maxMs) return null;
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
