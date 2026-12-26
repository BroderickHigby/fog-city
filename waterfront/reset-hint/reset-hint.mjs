// The reset prompt (owner, 2026-11-30: "R stays the crash reset, if someone crashes we should suggest
// they press R to reset and get them back on the track"). Pure: plain data in and out, no DOM, no clock.
//
// The prompt shows at once when:
//  - flip:  the car has tumbled and is not getting back up by itself: it has tumbled for RESET_HINT.flipAfter s,
//           or the game's own put-back is counting down (race/crash-view.js resetIn). A car that rolls and
//           rights itself within a second or so never shows it.
//  - crash: off (owner, 2026-12-04: "if you hit something, it just says big crash reset ... we shouldn't be so
//           quick to press reset if you hit a car, because it's not really useful"). A hit is not a reason to
//           reset: the car drives on. With RESET_HINT.crashPrompt on, a big hit shows it as before (the speed falls
//           by RESET_HINT.drop m/s or more within RESET_HINT.window s and the car is left under RESET_HINT.slow m/s).
//  - stuck: throttle or reverse held for RESET_HINT.stuck s and the car covers under RESET_HINT.progress m.
//           Or RESET_HINT.boxed s of pedal, to and fro, that never gets it RESET_HINT.boxM m away (between other cars).
//  - off / stuck in a race: the race's own help (race/course.mjs stepHelp) says so.
// It goes as soon as the car drives on: no tumble, on its wheels, at RESET_HINT.going m/s or more, and
// RESET_HINT.away m from where the prompt came up (a race prompt goes when the race's help goes). A crash or
// stuck prompt also goes after RESET_HINT.idle s with no throttle (a parked car is not nagged).
// The first RESET_HINT.times prompts in this browser carry a one-line tip (the record is passed in).

export const RESET_HINT = Object.freeze({
  key: 'fogcity.resetHint',
  times: 3, // prompts that carry the tip
  crashPrompt: false, drop: 10, window: 0.3, slow: 4, // big crash (off): m/s lost, within s, left under m/s
  flipAfter: 2.5, // s of tumbling before the flip prompt (a car that rights itself sooner never shows it)
  stuck: 2, progress: 1, pedal: 0.3, // stuck: s of pedal held, m covered, the pedal share that counts
  boxed: 6, boxM: 4, // boxed in: s of pedal, forward and back, without getting this many m away (2026-12-24: "it's hard to get back on track")
  going: 4, away: 4, // drives on: m/s, m from where the prompt came up
  jump: 3, // m moved in one tick past its speed: the car was put back
  idle: 4, // s with no pedal: a crash or stuck prompt goes
  padButton: 12, padName: 'D-pad ↑', // the gamepad's reset: d-pad up (with the ray gun out it changes the shot: pad-buttons.mjs padUp)
});

/** What this browser remembers: { shown (prompts that carried the tip) }. */
export function readResetHint(storage) {
  try {
    const v = JSON.parse(storage?.getItem?.(RESET_HINT.key) ?? 'null');
    return { shown: Math.max(0, Math.floor(Number(v?.shown) || 0)) };
  } catch { return { shown: 0 }; }
}
export function writeResetHint(storage, saved) {
  try { storage?.setItem?.(RESET_HINT.key, JSON.stringify({ shown: saved.shown })); return true; } catch { return false; }
}

export function createResetHint(saved = { shown: 0 }) {
  return { saved: { shown: saved.shown ?? 0 }, reason: null, tip: false, at: null, idle: 0, crash: false,
    stuckAt: null, stuckFor: 0, boxAt: null, boxFor: 0, recent: [], last: null };
}

const speedOf = (car) => Math.hypot(car?.speed ?? 0, car?.lateral ?? 0);

/**
 * One sim tick. s: {
 *   car ({ x, z, speed, lateral, grounded }), tumble (suspension.tumble or null), resetIn (s left before the
 *   game's auto reset, or null), throttle (-1..1), driving (the player drives this car: in the driver's seat,
 *   no menu, not walking), held (the race holds the brakes: the grid and the count), race ('off' | 'stuck' |
 *   null: the race's help), dt }.
 * Returns { hint, show, reason ('flip' | 'crash' | 'stuck' | 'off' | null), countdown (s or null), tip, save }.
 */
export function stepResetHint(h, { car = null, tumble = null, resetIn = null, throttle = 0, driving = false, held = false, race = null, dt = 0 } = {}) {
  const none = (hint) => ({ hint, show: false, reason: null, countdown: null, tip: false, save: null });
  if (!driving || !car) return none({ ...createResetHint(h.saved) });
  const v = speedOf(car), pedal = Math.abs(throttle) >= RESET_HINT.pedal;
  // (a reset moves the car in one tick: the game put it back, so the prompt goes and nothing counts as a crash)
  const last = { x: car.x, z: car.z };
  if (h.last && Math.hypot(car.x - h.last.x, car.z - h.last.z) > RESET_HINT.jump + 2 * v * dt) return none({ ...createResetHint(h.saved), last });
  // (the speed over the last RESET_HINT.window s, for a big crash; none while the car tumbles)
  const recent = tumble ? [] : [...h.recent, { v, dt }];
  let span = 0;
  for (let i = recent.length - 1; i >= 0; i--) { span += recent[i].dt; if (span > RESET_HINT.window) { recent.splice(0, i); break; } }
  const peak = Math.max(0, ...recent.map((r) => r.v));
  const bigHit = RESET_HINT.crashPrompt && !tumble && peak - v >= RESET_HINT.drop && v < RESET_HINT.slow;
  // (stuck: the pedal held and no ground covered)
  let { stuckAt, stuckFor } = h;
  if (!pedal || held || tumble || car.grounded === false) { stuckAt = null; stuckFor = 0; }
  else if (!stuckAt || Math.hypot(car.x - stuckAt.x, car.z - stuckAt.z) > RESET_HINT.progress) { stuckAt = { x: car.x, z: car.z }; stuckFor = 0; }
  else stuckFor += dt;
  let { boxAt, boxFor } = h;
  if (held || tumble || race || car.grounded === false) { boxAt = null; boxFor = 0; }
  else if (!boxAt || Math.hypot(car.x - boxAt.x, car.z - boxAt.z) > RESET_HINT.boxM) { boxAt = { x: car.x, z: car.z }; boxFor = 0; }
  else if (pedal) boxFor += dt;
  else if (h.idle + dt >= RESET_HINT.idle) { boxAt = null; boxFor = 0; } // (parked, not boxed in: to and fro at the curb, then a rider gets in)
  const stuck = stuckFor >= RESET_HINT.stuck || boxFor >= RESET_HINT.boxed;

  let { reason, at, idle, crash } = h;
  const wasShown = reason !== null;
  if (bigHit) crash = true;
  // (drives on: the crash and stuck prompts go)
  const away = at ? Math.hypot(car.x - at.x, car.z - at.z) : 0;
  const drivesOn = !tumble && car.grounded !== false && v >= RESET_HINT.going && away >= RESET_HINT.away;
  idle = pedal ? 0 : idle + dt;
  if (drivesOn || (idle >= RESET_HINT.idle && !bigHit)) crash = false;
  let next = null;
  if (tumble && (typeof resetIn === 'number' || (tumble.t ?? Infinity) >= RESET_HINT.flipAfter)) next = 'flip';
  else if (race === 'off') next = 'off';
  else if (race === 'stuck') next = 'stuck';
  else if (crash) next = 'crash';
  else if (stuck) next = 'stuck';
  else if (reason === 'stuck' && !drivesOn && idle < RESET_HINT.idle && !held) next = 'stuck';
  if (next === null) { crash = false; at = null; }
  else if (!wasShown || bigHit || (next === 'stuck' && reason !== 'stuck' && stuck)) { at = { x: car.x, z: car.z }; idle = 0; }
  let saved = h.saved, save = null, tip = h.tip;
  if (next !== null && !wasShown) {
    tip = saved.shown < RESET_HINT.times;
    if (tip) { saved = { shown: saved.shown + 1 }; save = saved; }
  }
  if (next === null) tip = false;
  const countdown = next !== null && next !== 'crash' && typeof resetIn === 'number' ? Math.max(0, resetIn) : null;
  return { hint: { saved, reason: next, tip, at, idle, crash, stuckAt, stuckFor, boxAt, boxFor, recent, last }, show: next !== null, reason: next, countdown, tip, save };
}

/**
 * The prompt's words: { title, detail, tip } for `reason` on `device` ('keys' | 'pad' | 'touch').
 * racing: a race runs (R puts the car back on the course line, rolling). countdown: s left before the auto reset.
 */
export function resetHintText(reason, { device = 'keys', racing = false, countdown = null } = {}) {
  if (!reason) return null;
  const how = device === 'touch' ? 'Tap Reset' : device === 'pad' ? `Press ${RESET_HINT.padName}` : 'Press R';
  const title = racing ? `${how} to rejoin the race` : `${how} to reset`;
  const what = { flip: 'Flipped', crash: 'Big crash', stuck: 'Stuck', off: 'Off the course' }[reason];
  const detail = countdown !== null ? `${what} · auto reset in ${countdown.toFixed(1)} s` : what;
  const where = racing ? 'on the course, rolling' : 'upright on the nearest road';
  const tip = device === 'touch' ? `Tip: Reset puts the car back ${where} (also in the Menu).`
    : `Tip: ${device === 'pad' ? RESET_HINT.padName : 'R'} puts the car back ${where}, any time.`;
  return { title, detail, tip };
}
