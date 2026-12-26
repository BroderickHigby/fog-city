// The passenger's four short answers to a bump, as notes (loop-sounds/score.mjs says how a score is written). They
// stand for the passenger's words (lines.mjs) while somebody else speaks: down for a tip that shrinks, up for one that grows.
// Each starts a moment after the crash itself (index.js AFTER), or the crash would cover it. Pure: numbers only.
import { hz, partEnd } from '../loop-sounds/score.mjs';

const part = (o) => Object.freeze({ at: 0, gain: 1, attack: .008, hold: 0, release: .12, ...o });
const score = (id, level, parts) => Object.freeze({ id, p: 0, level, parts: Object.freeze(parts.map(part)), seconds: Math.max(...parts.map((p) => partEnd(part(p)))) });
const reed = (o) => ({ wave: 'sawtooth', filter: { type: 'lowpass', hz: 1500, to: 520 }, ...o });
const whistle = (o) => ({ wave: 'triangle', ...o });

/** A careful passenger, a bump: "uh-oh", two reedy notes down. */
export const OUCH = score('bump-ouch', .2, [
  reed({ hz: hz('G4'), glide: [hz('F#4'), .09], hold: .06, release: .07 }),
  reed({ at: .16, hz: hz('E4'), glide: [hz('C4'), .2], hold: .11, release: .16 }),
]);
/** The tip is gone: three notes down, the last one sags. */
export const GONE = score('bump-gone', .22, [
  reed({ hz: hz('E4'), hold: .08, release: .07 }),
  reed({ at: .17, hz: hz('Eb4'), hold: .08, release: .07 }),
  reed({ at: .34, hz: hz('D4'), glide: [hz('A3'), .5], hold: .26, release: .3 }),
]);
/** A passenger who loves it: "woo-hoo", two slides up. */
export const WHEE = score('bump-whee', .17, [
  whistle({ hz: hz('A4'), glide: [hz('E5'), .11], hold: .07, release: .07 }),
  whistle({ at: .15, hz: hz('E5'), glide: [hz('B5'), .14], hold: .1, release: .2 }),
]);
/** The most a wild ride pays: the same, with a bright chord on top. */
export const FULL = score('bump-full', .18, [
  whistle({ hz: hz('A4'), glide: [hz('E5'), .11], hold: .07, release: .07 }),
  whistle({ at: .15, hz: hz('E5'), glide: [hz('B5'), .14], hold: .1, release: .12 }),
  whistle({ at: .34, hz: [hz('D5'), hz('F#5'), hz('A5')], gain: .5, hold: .12, release: .45 }),
]);

/** The answer to a bump that left the tip at `tip` and changed it by `change` cents: null when nothing changed. */
export function answerFor(wild, tip, change) {
  if (!change) return null;
  if (wild) return tip >= 2000 ? FULL : WHEE;
  return tip <= 0 ? GONE : OUCH;
}
