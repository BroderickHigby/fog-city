// What the passenger shouts when the player bumps into a car (issue 585), in the words of the three rider voices (voices/riders.mjs): a
// lady who has seen this city before, a young man from a startup, a tourist from England. A careful passenger has one line for each bump
// that shrinks the tip and one when it is gone; a wild one's lines take turns until the tip is full. At most five words. Pure.
//
// The recordings: assets/voices/<rider>/ (scripts/audio/story-voices.py). New words need a new recording; until then the passenger
// answers with a short sound (sounds.mjs).
import { RIDERS } from '../voices/riders.mjs';
import { changeOf } from './rules.mjs';

const row = (o) => Object.freeze({ careful: Object.freeze(o.careful), gone: o.gone, wild: Object.freeze(o.wild), full: o.full });
export const SHOUTS = Object.freeze({
  'rider-1': row({
    careful: ['Watch it, dear!', 'That was a car, dear!', 'Goodness! My casserole!', 'Eyes on the road!'],
    gone: 'No tip for you!',
    wild: ['Ooh! Do it again!', 'Hit another one, dear!', 'Faster! I am not knitting!', 'Just like the old days!'],
    full: 'Best cab ride ever!',
  }),
  'rider-2': row({
    careful: ['Whoa! My oat milk!', 'Easy! Easy! Easy!', 'That was a bug, right?', 'Dude! Pick a lane!'],
    gone: 'Zero tip. Zero stars.',
    wild: ['Woo-hoo! Ship it!', 'Yes! Break more things!', 'Again! Again! Again!', 'So much disruption!'],
    full: 'Take all my money!',
  }),
  'rider-3': row({
    careful: ['Oh! Mind that car!', 'Blimey! Do be careful!', 'Is that on the tour?', 'Oh no! My holiday photos!'],
    gone: 'Right! No tip, then!',
    wild: ['Woo! One more, please!', 'Smashing! Quite literally!', 'Better than the cable car!', 'Brilliant! Hit that one!'],
    full: 'Best holiday ever!',
  }),
});

/** All that this rider may shout on such a ride, in the order of `shoutFor` (fetched when they get in: index.js). */
export const shoutsOf = (rider, wild) => { const own = SHOUTS[rider]; return wild ? [...own.wild, own.full] : [...own.careful, own.gone]; };

/** The shout after bump `n` of the ride, or null when that bump changed nothing. */
export function shoutFor(rider, wild, n) {
  if (!changeOf(wild, n)) return null;
  const lines = shoutsOf(rider, wild), last = lines.length - 1;
  return changeOf(wild, n + 1) ? lines[(n - 1) % last] : lines[last];
}

/** Every line, for the recording script: [{ voice, text }]. */
export const riderLines = () => RIDERS.flatMap((voice) => [false, true].flatMap((wild) => shoutsOf(voice, wild).map((text) => ({ voice, text }))));
