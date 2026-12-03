// Race Dax: the "start a race" pop-up (owner, 2026-11-30: "we can also just have a button at the top
// right to start race or something or a pop up that tells them to press ... to start racing"). The
// three-honk challenge stays; this points at the quicker way. Pure: no DOM, no clock; the storage is
// passed in. The rule:
//  - The Start race button is up and can be pressed (startButton(): shown and enabled), and the
//    player has driven `after` seconds of that in this page: the pop-up shows for `show` seconds.
//  - At most once per page load, and on at most `times` page loads in this browser (localStorage, `key`).
//  - Never again once the player has started a race by any way (the button, the key, the pad, or the
//    honks): that is remembered, and a pop-up on screen goes at once.
// The key named by the device: T on a keyboard, the button on a touch screen, View on a gamepad.
import { START } from './start.mjs';

export const START_HINT = Object.freeze({
  key: 'fogcity.race.startHint',
  times: 3, // page loads that may show it
  after: 6, // s of driving with the button ready
  show: 7, // s
});

/** The pop-up's words on `device` ('keys' | 'touch' | 'pad'). */
export function startHintText(device = 'keys') {
  if (device === 'touch') return 'Tap Start race (top right) to race Dax';
  if (device === 'pad') return `Press ${START.padName} to start a race · or honk at Dax`;
  return `Press ${START.key} to start a race · or honk at Dax`;
}

/** What this browser remembers: { shown (page loads that showed it), used (a race was started) }. */
export function readStartHint(storage) {
  try {
    const v = JSON.parse(storage?.getItem?.(START_HINT.key) ?? 'null');
    return { shown: Math.max(0, Math.floor(Number(v?.shown) || 0)), used: Boolean(v?.used) };
  } catch { return { shown: 0, used: false }; }
}
export function writeStartHint(storage, saved) {
  try { storage?.setItem?.(START_HINT.key, JSON.stringify({ shown: saved.shown, used: saved.used })); return true; } catch { return false; }
}

export function createStartHint(saved = { shown: 0, used: false }) {
  return { saved: { ...saved }, ready: 0, done: false, until: null, clock: 0 };
}

/**
 * One drawn frame. s: { ready (the button shows and can be pressed), raced (a race runs or is
 * being set up: the phase is past 'offered'), dt }. Returns { hint, show (boolean), save (the record
 * to store when it changed, else null) }.
 */
export function stepStartHint(h, { ready = false, raced = false, dt = 0 } = {}) {
  let saved = h.saved, save = null;
  const clock = h.clock + dt;
  if (raced && !saved.used) { saved = { ...saved, used: true }; save = saved; }
  if (saved.used) return { hint: { ...h, saved, clock, until: null, done: true }, show: false, save };
  let { ready: readyFor, done, until } = h;
  readyFor = ready ? readyFor + dt : 0;
  if (!done && until === null && saved.shown < START_HINT.times && readyFor >= START_HINT.after) {
    until = clock + START_HINT.show;
    saved = { ...saved, shown: saved.shown + 1 };
    save = saved;
  }
  let show = until !== null && clock < until && ready;
  // (once its time is up, or the button goes away, this page's pop-up is done)
  if (until !== null && !show) { done = true; until = null; show = false; }
  return { hint: { saved, ready: readyFor, done, until, clock }, show, save };
}
