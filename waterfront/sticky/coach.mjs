// The Presidio run's short tutorial (owner, 2026-12-24: "Start at the Ferry Building with a short
// tutorial", a demo "someone [can] play without you explaining anything"). No lesson screen: one line at a
// time, at the moment the player needs it, in the words of the device in their hands, on the first loop
// only. Each line goes when its job is done or its time is up, and never comes back.
// Pure: the state is plain data, times are seconds passed in, no DOM, no clock.

/** The controls by device ('keys' | 'touch' | 'pad'). */
export const CONTROLS = Object.freeze({
  keys: Object.freeze({ gas: 'W', steer: 'A and D', brake: 'S', drift: 'Space', reset: 'press R' }),
  touch: Object.freeze({ gas: 'the right stick up', steer: 'the left stick', brake: 'the right stick down', drift: 'the Drift button', reset: 'tap Reset' }),
  pad: Object.freeze({ gas: 'RT', steer: 'the left stick', brake: 'LT', drift: 'RB', reset: 'press d-pad up' }),
});

/**
 * The steps in the order a player meets them. `when(s)` is true while the step may show; `done(s)` ends it
 * for good; `show` is the most seconds it stays. `s` is the coach's view of the game (see coachView).
 */
export const STEPS = Object.freeze([
  { id: 'launch', show: 12, when: (s) => s.race === 'grid' || s.race === 'countdown', done: (s) => s.race === 'racing',
    text: (c) => `Hold ${c.gas} through the countdown for a flying start` },
  { id: 'steer', show: 7, when: (s) => s.race === 'racing' && s.raceT > 2, done: (s) => s.raceT > 20,
    text: (c) => `Steer with ${c.steer}. ${cap(c.brake)} brakes. Beat the field to the Marina` },
  { id: 'drift', show: 6, when: (s) => s.race === 'racing' && s.raceT > 35, done: (s) => s.raceT > 90,
    text: (c) => `${cap(c.drift)} pulls the handbrake: drift the tight corners. Stuck? ${cap(c.reset)}` },
  { id: 'pickup', show: 30, when: (s) => s.fare === 'pickup', done: (s) => s.fare === 'drop',
    text: (c) => `Your first fare. Stop in the green circle with ${c.brake} and your rider gets in` },
  { id: 'clock', show: 8, when: (s) => s.fare === 'drop', done: (s) => s.toDrop !== null && s.toDrop < 150,
    text: () => 'To Fort Point under the bridge. Follow the arrow and beat the clock: time left is your tip' },
  { id: 'drop', show: 20, when: (s) => s.fare === 'drop' && s.toDrop !== null && s.toDrop < 150, done: (s) => s.fare !== 'drop',
    text: (c) => `Stop in the gold circle with ${c.brake} to let your rider out` },
]);

const cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);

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
