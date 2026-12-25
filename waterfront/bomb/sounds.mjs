// The sounds of Bomb on board, as notes (loop-sounds/score.mjs): the clock on the back of the car, the gates, the end.
import { cue } from '../street-events/sounds.mjs';

/** The clock: calm (above the line), and as the fuse burns: harder, higher, faster (mission.js says how often). */
export const TICK = cue('bomb-tick', 0.09, [{ wave: 'square', hz: 1960, attack: 0.001, hold: 0.004, release: 0.028, filter: { type: 'highpass', hz: 900 } }]);
export const TOCK = cue('bomb-tock', 0.24, [
  { wave: 'square', hz: 2349, attack: 0.001, hold: 0.012, release: 0.04, filter: { type: 'highpass', hz: 1000 } }, { wave: 'sine', hz: 196, attack: 0.001, hold: 0.01, release: 0.07, gain: 0.8 },
]);
/** The last seconds are counted: a horn, each one a step higher. */
export const COUNT = Object.freeze([740, 622, 523].map((hz, i) => cue('bomb-count' + (i + 1), 0.24, [{ wave: 'sawtooth', hz: [hz, hz * 2], hold: 0.12, release: 0.09, filter: { type: 'lowpass', hz: 2600 } }])));
/** It is set down on the back of the car. */
export const CLUNK = cue('bomb-clunk', 0.3, [{ wave: 'sine', hz: 130, glide: [58, 0.12], hold: 0.03, release: 0.16 }, { wave: 'noise', gain: 0.5, hold: 0.01, release: 0.07, filter: { type: 'lowpass', hz: 1400 } }]);
/** Through a gate: air that rushes up, and two bright notes. */
export const WHOOSH = cue('bomb-gate', 0.3, [
  { wave: 'noise', attack: 0.05, hold: 0.12, release: 0.5, filter: { type: 'bandpass', hz: 500, q: 1.4, to: 3600 } },
  { wave: 'sawtooth', hz: 110, glide: [440, 0.45], attack: 0.02, hold: 0.25, release: 0.25, gain: 0.35, filter: { type: 'lowpass', hz: 900, to: 2400 } },
  { at: 0.02, wave: 'triangle', hz: 880, hold: 0.05, release: 0.12, gain: 0.7 }, { at: 0.11, wave: 'triangle', hz: 1319, hold: 0.08, release: 0.3, gain: 0.7 },
]);
/** Boom: a deep thud, and a lot of frosting that comes down. */
export const BOOM = cue('bomb-boom', 0.5, [
  { wave: 'sine', hz: 120, glide: [32, 0.5], hold: 0.12, release: 0.6 }, { wave: 'noise', hold: 0.06, release: 0.5, filter: { type: 'lowpass', hz: 2400, to: 160 } },
  ...[0.34, 0.45, 0.52, 0.63, 0.78, 0.96].map((at, i) => ({ at, wave: 'noise', gain: 0.4, attack: 0.002, hold: 0.015, release: 0.07, filter: { type: 'bandpass', hz: 420 + 130 * (i % 3), q: 2.2, to: 180 } })),
]);
/** It was cake: a cork, and a small fanfare. */
export const PARTY = cue('bomb-party', 0.26, [
  { wave: 'sine', hz: 320, glide: [900, 0.05], attack: 0.001, hold: 0.02, release: 0.04 }, { wave: 'noise', gain: 0.5, hold: 0.01, release: 0.09, filter: { type: 'highpass', hz: 1800 } },
  ...[587, 740, 880, 1175].map((hz, i) => ({ at: 0.14 + i * 0.1, wave: 'triangle', hz, hold: i === 3 ? 0.25 : 0.05, release: i === 3 ? 0.5 : 0.1 })),
  ...[1175, 1480, 1760].map((hz) => ({ at: 0.44, wave: 'triangle', hz, hold: 0.25, release: 0.5, gain: 0.4 })),
]);
