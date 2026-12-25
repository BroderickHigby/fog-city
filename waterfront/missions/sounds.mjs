// The missions' own two sounds, as notes (loop-sounds/score.mjs).
import { cue } from '../street-events/sounds.mjs';

/** Bay FM has a job for you: three quick notes up, like a radio's own call sign. */
export const CALL = cue('mission-call', 0.2, [
  { wave: 'triangle', hz: 659, hold: 0.05, release: 0.12 }, { at: 0.11, wave: 'triangle', hz: 880, hold: 0.05, release: 0.12 }, { at: 0.22, wave: 'triangle', hz: 1319, hold: 0.09, release: 0.3 },
]);
