// The runaway robotaxi's own voice, as notes (loop-sounds/score.mjs): it chirps as it comes, squeaks when it is hit, and goes down with
// a long sigh.
import { cue } from '../street-events/sounds.mjs';

/** "Excuse me": two quick bells up, twice. */
export const CHIRP = cue('taxi-chirp', 0.22, [
  { wave: 'square', hz: 988, hold: 0.05, release: 0.05, gain: 0.5, filter: { type: 'lowpass', hz: 3200 } }, { at: 0.09, wave: 'square', hz: 1319, hold: 0.07, release: 0.08, gain: 0.5, filter: { type: 'lowpass', hz: 3200 } },
  { at: 0.27, wave: 'square', hz: 988, hold: 0.05, release: 0.05, gain: 0.5, filter: { type: 'lowpass', hz: 3200 } }, { at: 0.36, wave: 'square', hz: 1319, hold: 0.09, release: 0.12, gain: 0.5, filter: { type: 'lowpass', hz: 3200 } },
]);
/** Hit: a squeak that falls. */
export const SQUEAK = cue('taxi-squeak', 0.24, [
  { wave: 'triangle', hz: 1760, glide: [620, 0.22], hold: 0.12, release: 0.12 }, { at: 0.24, wave: 'triangle', hz: 1175, glide: [440, 0.16], hold: 0.08, release: 0.1, gain: 0.7 },
]);
/** Its battery is empty. */
export const SIGH = cue('taxi-sigh', 0.3, [
  { wave: 'sawtooth', hz: 660, glide: [55, 1.5], hold: 1.2, release: 0.4, gain: 0.5, filter: { type: 'lowpass', hz: 1400, to: 220 } }, { wave: 'triangle', hz: 330, glide: [41, 1.5], hold: 1.2, release: 0.5 },
]);
