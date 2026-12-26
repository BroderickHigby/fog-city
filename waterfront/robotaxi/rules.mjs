// Runaway robotaxi: what it pays, what the screen says. Pure. (How the robotaxi drives and what a hit takes: flight.mjs.)
export const GAME = Object.freeze({
  /** Three stars under this time (s), two under this one; and what each is worth (dollars). */
  three: 125, two: 180, cash: Object.freeze([200, 300, 400]),
  /** Lost and played again from there: the battery it begins with, and the time that is counted for the parts before (s). */
  stages: Object.freeze([1, 0.67, 0.34]), partS: 40,
  /** Tokens it loses: one every so many seconds while somebody is this close behind it (m), so many at a hit; what one is worth (cents). */
  tokenS: 0.8, tokenM: 55, burst: 7, cents: 100,
});
/** Which part of the mission the battery is in: 0, 1, 2. */
export const stageOf = (battery) => (battery > GAME.stages[1] ? 0 : battery > GAME.stages[2] ? 1 : 2);

/** What the robotaxi says when it is hit, one after the other: always polite. At most 16 characters. */
const POLITE = Object.freeze(['Ouch!', 'Rerouting!', 'How rude!', '1 star!', 'Updating...', 'Call support!', 'Not my exit!', 'I need a nap']);
/** The words for what happened: [text, whose (its own words or the game's)] or null. */
export function shout(event) {
  if (event.type === 'hit') return [POLITE[(event.hits - 1) % POLITE.length], 'taxi'];
  if (event.type === 'boxed') return ['Boxed in!', 'game'];
  if (event.type === 'warn') return ['It’s getting away!', 'game'];
  return null;
}

/** How it ended: `how` 'empty' (its battery) or 'away', after `seconds`, begun in part `stage`. */
export function settle({ how, seconds, stage = 0 }) {
  if (how !== 'empty') return { won: false, title: 'It got away!', lines: ['Stay close to it!'] };
  const t = seconds + stage * GAME.partS, stars = t <= GAME.three ? 3 : t <= GAME.two ? 2 : 1;
  return { won: true, stars, cash: GAME.cash[stars - 1], title: 'Stopped!', lines: [] };
}
