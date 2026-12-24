// What every kind of Playground challenge shares: points in the game's frame, the people-first rule,
// medals and the clock text. Pure: no DOM, no three.js, no clock.
// A leaf: it imports nothing from the Playground, so every kind module can import it (README.md, "Imports").
import { toLocal } from '../../../src/geo/project.ts';

export const MEDALS = Object.freeze(['bronze', 'silver', 'gold']);
export const MPH = 2.23694;
export const DEG = 180 / Math.PI;
export const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

/** A point of the challenge data in local metres: `{ lat, lon }` or `{ x, z }`. */
export const local = (p) => (p.lat !== undefined ? toLocal(p.lat, p.lon) : { x: p.x, z: p.z });
export const forward = (heading) => ({ fx: Math.sin(heading), fz: -Math.cos(heading) });

/** A point relative to a line through `o` facing `heading`: along (forward +) and across (right +). */
export function frame(o, heading, p) {
  const { fx, fz } = forward(heading), dx = p.x - o.x, dz = p.z - o.z;
  return { along: dx * fx + dz * fz, across: -dx * fz + dz * fx };
}

/** The medal a value earns: thresholds [bronze, silver, gold]; `lower`: a smaller value is better (time). */
export function medalFor(value, [b, s, g], lower = false) {
  const ok = (t) => (lower ? value <= t : value >= t);
  return ok(g) ? 'gold' : ok(s) ? 'silver' : ok(b) ? 'bronze' : null;
}

/** "1:02.4". Rounded to a tenth first: 119.96 seconds are "2:00.0", not "1:60.0". */
export function clock(seconds) {
  const tenths = Math.round(Math.max(0, seconds) * 10), rest = tenths % 600;
  return `${(tenths - rest) / 600}:${(rest / 10).toFixed(1).padStart(4, '0')}`;
}
/** A par time, in whole seconds: "2:21". */
export const parClock = (seconds) => clock(Math.round(seconds)).slice(0, -2);

/**
 * People first, for every kind (kinds/index.mjs puts it in front of each run's step): when the car's
 * personBumps goes up the run fails with no score. Returns the failed step, or null.
 */
export function guard(state, sample) {
  const bumps = sample.car?.personBumps ?? 0;
  if (state.bumps === undefined || bumps < state.bumps) state.bumps = bumps; // (a placed car starts at 0)
  if (bumps > state.bumps) return { status: 'failed', reason: 'People first: you touched someone. No score.', hud: state.hud, events: [] };
  return null;
}

/**
 * The frame of a run, so a kind writes only its own rules: `init` is the kind's state, and
 * `body(sample, state, events, hud)` is called once per drawn frame. It sets the run box with `hud({ clock,
 * lines, target, progress, meter? })` (`target`: `{ x, z, label, way? }`, the arrow's; with `way` the point is only the
 * way on along a course, and its distance is not shown; `meter`: a gauge under the lines, `{ label, value 0..1, tone?,
 * warn? }`, drawn red from `warn`, 0.75 when left out), pushes to `events`, and returns a finished step
 * (`{ status: 'done', result, hud, events }` or `{ status: 'failed', reason, hud, events }`) or nothing while
 * the run goes on. Returns { step(sample), state }.
 */
export function makeRun(init, body) {
  const st = { hud: { clock: 0, lines: [], target: null, progress: 0 }, ...init };
  const hud = (h) => (st.hud = h);
  function step(s) {
    const events = [];
    return body(s, st, events, hud) ?? { status: 'running', hud: st.hud, events };
  }
  return { step, state: st };
}
