// The sounds of a chase, as notes (loop-sounds/score.mjs): the horn before a ram, tires, a bump.
import { cue } from '../../street-events/sounds.mjs';

/** An angry double horn: two reeds a third apart, twice. */
export const HONK = cue('chase-honk', 0.2, [
  { wave: 'sawtooth', hz: [349, 440], hold: 0.1, release: 0.05, filter: { type: 'lowpass', hz: 1500, q: 0.8 } },
  { at: 0.2, wave: 'sawtooth', hz: [349, 440], hold: 0.2, release: 0.08, filter: { type: 'lowpass', hz: 1500, q: 0.8 } },
]);
/** Tires that slide: a narrow band of noise that drops. */
export const SCREECH = cue('chase-screech', 0.26, [
  { wave: 'noise', attack: 0.03, hold: 0.35, release: 0.35, filter: { type: 'bandpass', hz: 2100, q: 9, to: 1500 } },
  { wave: 'noise', gain: 0.5, attack: 0.05, hold: 0.3, release: 0.3, filter: { type: 'bandpass', hz: 3150, q: 11, to: 2300 } },
]);
/** Metal on metal: a thud and a rattle. */
export const BUMP = cue('chase-bump', 0.34, [
  { wave: 'sine', hz: 92, glide: [44, 0.12], hold: 0.02, release: 0.16 },
  { wave: 'noise', gain: 0.8, hold: 0.02, release: 0.12, filter: { type: 'lowpass', hz: 1800, to: 500 } },
  { at: 0.03, wave: 'noise', gain: 0.35, hold: 0.02, release: 0.25, filter: { type: 'bandpass', hz: 3600, q: 3 } },
]);
