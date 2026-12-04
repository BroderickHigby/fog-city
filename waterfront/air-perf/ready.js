// Is the city round the player built? (air-perf 4, 2026-12-02)
//
// The start menu is playable some seconds before the start area is complete: tiles, far cells, the queued
// districts, landmark models, their textures and their shader programs keep arriving (about 5 s more at CPU
// x1 and 15 s at x3). A drive that begins in that time runs at a few frames a second. A race start moves
// the player to the grid of the nearest course, where nothing is built yet. So:
//   - `phase.settling` is true while the game waits for the city (the menu before the city is complete, a
//     race start's dark screen). The budgets that spread work over frames (texture uploads, far cells,
//     queued districts, first use of a shader program) are wide then, so the wait is short. In play they
//     are narrow, so a frame stays short.
//   - createReadiness({ busy }) says when nothing is arriving: busy() returns a short reason or null, and
//     the city counts as ready once busy() has been null for QUIET_MS.
//   - createStartHold({ ready, now }) keeps a start that was pressed early: ask(choice) is true when the
//     start may happen now; else the choice is kept, and take() hands it back when the city is ready or
//     after MAX_HOLD_MS (the game never waits for ever on one file).
// Off with ?readyHold=0, ?trailer=, ?quality=cinema, ?perf, ?view= and review cameras (see readyHoldAllowed).
import { pageQuality } from '../load-time/quality.js';

export const QUIET_MS = 350;
export const MAX_HOLD_MS = 25000;
export const MAX_RACE_HOLD_MS = 12000;

/** The one switch the budgets read (texture-gate.js, shader-gate.js, start-queue.js, src/render/far-layer.ts). */
export const phase = (globalThis.__fcAirPhase ??= { settling: false, scale: 1 });
// (?settleScale=x scales every settle budget, for runs that weigh a smooth menu against a short wait)
{
  const s = Number(typeof location === 'undefined' ? NaN : new URLSearchParams(location.search).get('settleScale'));
  if (Number.isFinite(s) && s > 0) phase.scale = s;
}

export function readyHoldAllowed(params) {
  if (params.get('readyHold') === '0' || params.has('trailer') || pageQuality.cinema) return false;
  if (params.get('readyHold') === '1') return true;
  // (?perf and ?view: the repo's QA scripts click a start and expect it at once; ?readyHold=1 keeps the hold for runs)
  for (const key of ['sight', 'photo', 'reviewCamera', 'buildingId', 'postcard', 'perf', 'view']) if (params.has(key)) return false;
  return params.get('fly') !== '1';
}

export function createReadiness({ busy, quietMs = QUIET_MS, now = () => performance.now() }) {
  let quietSince = null, last = 'start';
  const log = []; // (the reasons the city waited for, with the time each began: info() for runs and tests)
  return {
    /** Call once per frame. True once nothing has been arriving for quietMs. */
    check() {
      const t = now();
      let why = null;
      try { why = busy() || null; } catch { why = null; }
      if (why !== last && log.length < 200) log.push([Math.round(t), why]);
      last = why;
      if (why) { quietSince = null; return false; }
      quietSince ??= t;
      return t - quietSince >= quietMs;
    },
    /** What the city was waiting for at the last check (null: nothing). */
    get waitingFor() { return last; },
    /** The reasons in the order they came, each with its start time (ms). */
    log: () => log.slice(),
    reset() { quietSince = null; },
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
