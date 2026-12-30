// The big tipper (issue 854): now and then a rider tips big. Pure: no DOM, no storage, no clock; the roll comes in.
// About one paid fare in 20, and surely by the 30th paid fare since the last one, so a long dry spell has an end. The tip is
// twice the fare, at least $20 and at most $80, in whole steps of $5. In-game money only: never sold, never real money.
// Ride along (the cab drives itself) and a fare that paid nothing never get one.

export const BIG_TIP = Object.freeze({ chance: 0.05, by: 30, times: 2, least: 2000, most: 8000, step: 500 });

/** The big tip for a fare that paid `fareCents`, in cents. */
export function bigTipCents(fareCents) {
  const c = Math.max(0, Number(fareCents) || 0) * BIG_TIP.times;
  const stepped = Math.round(c / BIG_TIP.step) * BIG_TIP.step;
  return Math.min(BIG_TIP.most, Math.max(BIG_TIP.least, stepped));
}

/** Can this fare (the game's `fare` event: { cents, mode }) have a big tipper at all? */
export const eligible = (fare) => Boolean(fare) && fare.mode !== 'ride_along' && Number(fare.cents) > 0;

/**
 * Is this paid fare a big tipper? `record`: { since } (paid fares since the last big tip, before this one); `roll`: a number
 * in [0, 1); `force`: a test switch (?bigtip=1) that makes the next one certain.
 */
export function rollBigTip(record, roll, { force = false } = {}) {
  const since = Math.max(0, Math.floor(Number(record?.since) || 0));
  return force || since + 1 >= BIG_TIP.by || roll < BIG_TIP.chance;
}

/** The words of the two notes: the reveal first ("Big tipper!"), then what it paid. */
export function revealWords(cents) {
  const dollars = '$' + Math.round(cents / 100);
  return { first: { title: 'Big tipper!', line: 'Your rider is digging deep…' }, then: { title: '+' + dollars + ' tip', line: 'A big tipper: ' + dollars + ' on top of the fare' } };
}

/** The reveal on its card (card.js): "Big tipper!" this long (s), then what it paid this long (s). Counted only while the card is
 *  on the screen (loops/hud.js onScreen): a card that waits behind another, or for a menu, keeps its time. A drawn frame counts
 *  at most `frameMost` s (the loops' own cap on a frame's time): a slow or stepped game shows each step for a few frames. */
export const REVEAL = Object.freeze({ first: 1.6, then: 4.2, late: 12, giveUp: 90, frameMost: 0.1 });

/**
 * Which words the card shows: 'first' ("Big tipper!"), 'then' (the amount), or null (done). `seen`: seconds the card has been on
 * the screen; `late`: it came on the screen more than REVEAL.late s after the drop, so there is no suspense left to build: the
 * amount alone.
 */
export function revealStep(seen, { late = false } = {}) {
  const s = Math.max(0, Number(seen) || 0);
  if (late) return s < REVEAL.then ? 'then' : null;
  return s < REVEAL.first ? 'first' : s < REVEAL.first + REVEAL.then ? 'then' : null;
}
