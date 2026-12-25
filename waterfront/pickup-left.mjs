// A pickup the player does not go to ends by itself, quietly: its marker, clock and route go away (owner, 2026-12-24: "If I'm
// far away from the person I need to pick up, then you just don't need to pick the person up"; "I'm not going to go pick this
// passenger up ... I'd like it to just not show the arrow").
// Pure: no DOM, no clock.
export const PICKUP_LEFT = {
  /** A car that came this near (m) was at the stop ... */
  at: 45,
  /** ... and has passed it by when it is this much farther again: room to brake late and back up. */
  passed: 70,
  /** A car that goes on at this pace (m/s: 20 mph) for this long (s) after the stop did not brake for it, and is past it too.
   *  (From 97 mph a car stands within 1.5 s: late brakers keep their rider.) */
  fast: 9, fastS: 1.6,
  /** A car off the way to the rider has driven off when it is this much farther than it was: room for a turn around the block. */
  away: 150,
};

/**
 * One look. near: what the last look gave (null at the start); trip: the booking's id; metres: car to rider, straight;
 * onWay: the car follows the drawn route toward the rider (a road may bend away from them first); speed: the car's (m/s);
 * dt: the time since the last look (s). Gives { near, left }.
 */
export function stepPickup(near, { trip, metres, onWay = false, speed = 0, dt = 0 }) {
  const known = near?.trip === trip ? near : { least: metres, from: metres, past: 0 };
  const least = Math.min(known.least, metres), from = onWay ? metres : Math.min(known.from, metres);
  // (the drawn route may go past the rider on the other side of a wide street and come back: nobody who follows it has passed them)
  const passes = least <= PICKUP_LEFT.at && !onWay, past = passes && metres > known.least && speed > PICKUP_LEFT.fast ? known.past + dt : 0;
  return { near: { trip, least, from, past }, left: past > PICKUP_LEFT.fastS || (passes && metres > least + PICKUP_LEFT.passed) || metres > from + PICKUP_LEFT.away };
}
