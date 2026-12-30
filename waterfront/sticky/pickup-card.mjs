// The calm ride's card (issue 911, owner 2026-12-30: "make the pickup of the passenger clear right after the race finishes"): from the
// opening race's line to Fort Point one card says who waits, where, how far, where they go, and which control stops the car, in the
// words of the device in the player's hands. Pure: words in, words out. The DOM is sticky/index.js's.
//   node --test waterfront/sticky/pickup-card.spec-node.mjs

/** How to stop in the circle, by device ('keys' | 'pad' | 'touch' | 'trainer' | 'auto'). */
export const STOP_WORDS = Object.freeze({
  keys: 'S to stop in the green circle',
  pad: 'LT to stop in the green circle',
  touch: 'Pull the right stick to stop in the green circle',
  trainer: 'Stop pedalling in the green circle',
  // (the game steers a hands-off trainer rider and stops the car at the circle itself: nothing to do, main.js trainerFare)
  auto: 'The car stops for you at the green circle',
});

/** Meters as a player reads them: "350 m" under a kilometre, "1.4 km" from there. */
export function way(m) {
  const tens = Math.max(10, Math.round(Math.max(0, m) / 10) * 10);
  return tens < 1000 ? tens + ' m' : (tens / 1000).toFixed(1) + ' km';
}

/**
 * The card, or null when no calm ride is on. `fare`: { phase ('pickup' | 'drop'), calm, pickup: { label }, drop: { label } }.
 * `left`: meters to the stop ahead. `device`: as STOP_WORDS. Returns { kicker, title, line, how }: `how` names the control only
 * near the stop and for the pickup; at the drop it says the same once the car is close.
 */
export function pickupCard({ fare = null, left = null, device = 'keys' } = {}) {
  if (!fare?.calm || (fare.phase !== 'pickup' && fare.phase !== 'drop')) return null;
  const how = STOP_WORDS[device] ?? STOP_WORDS.keys;
  const far = left === null ? '' : way(left);
  if (fare.phase === 'pickup') {
    return { kicker: 'Your passenger', title: 'Passenger at ' + fare.pickup.label, line: [far, 'to ' + placeOf(fare.drop.label)].filter(Boolean).join(' · '), how };
  }
  return { kicker: 'Taking them to', title: placeOf(fare.drop.label), line: far, how: left !== null && left < 150 ? how.replace('green', 'gold') : '' };
}

/** "Fort Point · Golden Gate Bridge" -> "Fort Point · the Presidio": where it is, in the words the owner uses. */
const placeOf = (label) => (label ?? '').split(' · ')[0] + ' · the Presidio';

/**
 * After the opening race (sticky/index.js showFinish): which passenger is booked at once, and whether the list has the calm ride's row.
 * `ferry`: the race began at the Ferry Building (its line is on Marina Blvd, where the way to Crissy Field starts). `loopFare`: ?loopFare=1,
 * the old loop's rider on Marina Blvd. `rider`: a trainer rider (the calm ride is the cooldown after the effort, issue 911).
 * Returns { book: 'marina' | 'crissy' | null, row: boolean }.
 */
export function afterOpening({ ferry = false, loopFare = false, rider = false } = {}) {
  if (!ferry) return { book: null, row: false };
  if (loopFare) return { book: 'marina', row: false };
  return rider ? { book: 'crissy', row: false } : { book: null, row: true };
}
