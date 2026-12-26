// The bump meter of a taxi ride (issue 585): how many times the player's car has bumped into another car with
// this passenger aboard, what the passenger makes of it, and what it does to the tip. Most passengers take $2
// off the tip for each bump; about two in five love a wild ride and add $2 for each. Bumps stay a joke: they
// cost or pay nothing beyond the tip. Pure: no DOM, no clock, no sound (index.js shows it).

export const BUMPS = Object.freeze({
  /** Ticks (60 a second) without a touch after which a hit on the same car counts again: a long scrape is one bump. */
  again: 60,
  /** m/s the player's own car must move toward the other one. A car that runs into the player's is not the player's bump. */
  toward: .25,
  /** Cents: the tip of a ride without a bump, what a bump takes off or adds, the most a wild ride pays. */
  tip: 1000, step: 200, most: 2000,
});

/** The moods (sticky/fare-run.mjs MOODS) that love a wild ride: for them each bump pays. */
export const WILD = Object.freeze(['hurry', 'local']);
export const isWild = (mood) => WILD.includes(mood);

/**
 * A contact with a car, by its key: the traffic, the cars at the curb, the parked cars of the main drive, a car
 * the player left in the street, a race car. Walls have no contact, and a cone, a bin, a cart, a person or a
 * streetcar has another key.
 */
export const isCar = (key) => /^(?:traffic-|kerb-|parked:|race:)/.test(String(key));

/** A fresh count: `n` bumps, and when each car was touched last. */
export const createCount = () => ({ n: 0, touched: new Map() });

/**
 * How fast the player's car moves toward what it touches (m/s): the contact's normal points from there to the car.
 * `car` is the game's own car (src/sim/car.ts): its speed ahead and across, and its compass heading.
 */
export function toward(car, contact) {
  if (!car) return 0;
  const s = Math.sin(car.heading), c = Math.cos(car.heading), across = car.lateral ?? 0;
  return -((s * car.speed + c * across) * contact.nx + (s * across - c * car.speed) * contact.nz);
}

/**
 * One tick of the drive. `contacts` is what the player's car touched in it, `car` the player's car before the
 * tick, `tick` the game's own count of ticks. Changes `count` and returns how many new bumps there were. The
 * same car counts once for as long as the touching goes on, and again after a second without.
 */
export function countBumps(count, contacts, car, tick) {
  let fresh = 0;
  for (const k of contacts) {
    if (!isCar(k.key)) continue;
    let t = count.touched.get(k.key);
    if (!t || tick - t.at > BUMPS.again) count.touched.set(k.key, (t = { at: tick, counted: false }));
    t.at = tick;
    if (!t.counted && toward(car, k) >= BUMPS.toward) { t.counted = true; count.n++; fresh++; }
  }
  return fresh;
}

/** The tip after `n` bumps, in cents. */
export const tipOf = (wild, n) => (wild ? Math.min(BUMPS.most, n * BUMPS.step) : Math.max(0, BUMPS.tip - n * BUMPS.step));

/** What the last bump did to the tip, in cents: 0 once the tip is gone, or at its most. */
export const changeOf = (wild, n) => (n > 0 ? tipOf(wild, n) - tipOf(wild, n - 1) : 0);

/**
 * The passenger's face (faces.mjs draws it). A careful one: glad, uneasy, upset, then angry with no tip left. A
 * wild one waits for the fun, then grins, laughs, and has stars in the eyes at the full tip.
 */
export function faceOf(wild, n) {
  if (wild) return n <= 0 ? 'wild' : tipOf(true, n) >= BUMPS.most ? 'stars' : n < 4 ? 'grin' : 'laugh';
  return n <= 0 ? 'glad' : tipOf(false, n) <= 0 ? 'angry' : n < 3 ? 'uneasy' : 'upset';
}

/** The passenger's stars and word when they get out (lively-fares/show.mjs): what the face has said all along. */
export function ratingOf(wild, n) {
  if (wild) return n <= 0 ? { stars: 2, word: 'Too tame!' } : n < 4 ? { stars: 4, word: 'Fun!' } : { stars: 5, word: 'Wild!' };
  return n <= 0 ? { stars: 5, word: 'Smooth!' } : tipOf(false, n) <= 0 ? { stars: 1, word: 'Ouch!' } : { stars: n < 3 ? 4 : 2, word: 'Bumpy!' };
}

/** Does the passenger leave with the good line (true) or with the other one? The good lines of the careful ones praise a smooth
 *  ride ("Five stars."), and their other lines tell of a bump: one is enough for those. */
export const isPleased = (wild, n) => (wild ? ratingOf(wild, n).stars > 3 : n <= 0);

/** A sum in whole dollars: "$8". */
export const dollars = (cents) => '$' + Math.round(cents / 100);

/** "+$2" or "−$2". */
export const signed = (cents) => (cents < 0 ? '−' : '+') + dollars(Math.abs(cents));

/** What the meter says while the passenger gets settled: what a bump is worth to this one ("Bumps −$2"). */
export const dealText = (wild) => 'Bumps ' + signed(wild ? BUMPS.step : -BUMPS.step);

/** The one line of the result: "4 bumps · Tip $2". */
export const resultLine = (n, cents) => (n ? n + (n === 1 ? ' bump' : ' bumps') : 'No bumps') + ' · Tip ' + dollars(cents);
