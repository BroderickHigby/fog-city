// The street events' sounds as notes (loop-sounds/score.mjs says how a score is written), and the notes the kinds share.
// Pure: numbers only. sound.js plays a score where it happens. All in D major, like the loops' other cues.
import { TAIL, hz } from '../loop-sounds/score.mjs';

const part = (o) => Object.freeze({ at: 0, gain: 1, attack: 0.004, hold: 0, release: 0.2, ...o });
/** A cue: `level` its loudness into the game's bus (the loops' own cues are 0.1 to 0.3), `parts` its voices. */
export function cue(id, level, parts) {
  const list = Object.freeze(parts.map(part));
  return Object.freeze({ id, p: 0, level, seconds: +Math.max(...list.map((p) => p.at + p.attack + p.hold + p.release + TAIL)).toFixed(3), parts: list });
}

/** The D major pentatonic from D5 up: what is picked up one after another climbs it, a note higher each time. */
const STEPS = Object.freeze(['D5', 'E5', 'F#5', 'A5', 'B5', 'D6', 'E6', 'F#6', 'A6', 'B6'].map(hz));
export const noteAt = (n) => STEPS[Math.max(0, Math.min(STEPS.length - 1, Math.floor(n)))];

const coins = new Map();
/** The n-th coin of a run: a small bell, a note higher each time (it stays on the top notes, turn about, when the run is long). */
export function coin(n) {
  const k = n < STEPS.length ? n : STEPS.length - 2 + (n % 2);
  if (!coins.has(k)) coins.set(k, cue('coin' + k, 0.15, [
    { wave: 'sine', hz: noteAt(k), attack: 0.002, release: 0.16 },
    { wave: 'sine', hz: noteAt(k) * 2.01, gain: 0.35, attack: 0.001, release: 0.09 },
    { wave: 'triangle', hz: noteAt(k) * 1.5, gain: 0.2, at: 0.035, attack: 0.002, release: 0.14 },
  ]));
  return coins.get(k);
}
/** The money lands in the cash: two warm notes and a sparkle. */
export const CASH = cue('cash', 0.16, [
  { wave: 'sine', hz: hz('A5'), attack: 0.003, release: 0.18 },
  { wave: 'sine', hz: hz('D6'), at: 0.07, attack: 0.003, hold: 0.02, release: 0.34 },
  { wave: 'sine', hz: hz('D7'), at: 0.07, gain: 0.22, attack: 0.002, release: 0.18 },
]);
