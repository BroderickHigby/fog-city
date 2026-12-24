// The Presidio run's short tutorial (owner, 2026-12-24: "Start at the Ferry Building with a short
// tutorial", a demo "someone [can] play without you explaining anything"). No lesson screen: one line at a
// time, at the moment the player needs it, in the words of the device in their hands, on the first loop
// only. Each line goes when its job is done or its time is up, and never comes back. The grid has its own
// line ("Hold W to accelerate", race/start-hint), so the coach starts after the green light.
// Pure: the state is plain data, times are seconds passed in, no DOM, no clock.

/** The controls by device ('keys' | 'touch' | 'pad'). */
export const CONTROLS = Object.freeze({
  keys: Object.freeze({ steer: 'A D steer · S brakes', drift: 'Space drifts · R resets', brake: 'S' }),
  touch: Object.freeze({ steer: 'Left stick steers', drift: 'Hold Drift in tight corners', brake: 'Pull the right stick' }),
  pad: Object.freeze({ steer: 'Left stick steers · LT brakes', drift: 'RB drifts · D-pad ↑ resets', brake: 'LT' }),
});

/**
 * The steps in the order a player meets them. `when(s)` is true while the step may show; `done(s)` ends it
 * for good; `show` is the most seconds it stays. `s` is the coach's view of the game (see stepCoach). One
 * short line each (owner, 2026-12-24: "way too much text", above all on a phone).
 */
export const STEPS = Object.freeze([
  { id: 'steer', show: 6, when: (s) => s.race === 'racing' && s.raceT > 2, done: (s) => s.raceT > 20, text: (c) => c.steer },
  { id: 'drift', show: 5, when: (s) => s.race === 'racing' && s.raceT > 35, done: (s) => s.raceT > 90, text: (c) => c.drift },
  { id: 'pickup', show: 30, when: (s) => s.fare === 'pickup', done: (s) => s.fare === 'drop', text: () => 'Stop in the green circle' },
  { id: 'clock', show: 6, when: (s) => s.fare === 'drop', done: (s) => s.toDrop !== null && s.toDrop < 150, text: () => 'Fort Point before the clock runs out' },
  { id: 'drop', show: 20, when: (s) => s.fare === 'drop' && s.toDrop !== null && s.toDrop < 150, done: (s) => s.fare !== 'drop', text: () => 'Stop in the gold circle' },
]);


/** A coach for a player who has `seen` these step ids before (from storage). `on`: the first loop. */
export const createCoach = ({ on = true, seen = [] } = {}) => ({ on, seen: [...seen], current: null, t: 0 });

/**
 * One frame. `view`: { race (phase), raceT (s since green), fare (phase of the loop's fare or null),
 * toDrop (m to the drop or null) }, `dt` (s). Returns { coach, line (text to show or null), changed (a step
 * ended this frame: save `coach.seen`) }.
 */
export function stepCoach(coach, view, dt, device = 'keys') {
  if (!coach.on) return { coach, line: null, changed: false };
  const c = CONTROLS[device] ?? CONTROLS.keys;
  let { current, t, seen } = coach, changed = false;
  if (current) {
    const step = STEPS.find((x) => x.id === current);
    t += dt;
    if (step.done(view) || !step.when(view) || t > step.show) { seen = [...seen, current]; current = null; t = 0; changed = true; }
  }
  if (!current) {
    const step = STEPS.find((x) => !seen.includes(x.id) && x.when(view) && !x.done(view));
    if (step) { current = step.id; t = 0; }
  }
  const next = { ...coach, current, t, seen };
  return { coach: next, line: current ? STEPS.find((x) => x.id === current).text(c) : null, changed };
}

export const COACH_KEY = 'fogcity.coach.v1';
/** The step ids this browser has seen. */
export function readSeen(storage) {
  try { const v = JSON.parse(storage?.getItem?.(COACH_KEY) ?? '[]'); return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []; } catch { return []; }
}
export function writeSeen(storage, seen) {
  try { storage?.setItem?.(COACH_KEY, JSON.stringify(seen)); } catch { /* storage is optional */ }
}
