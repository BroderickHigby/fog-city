// A pickup the player drives away from ends by itself, quietly (owner, 2026-12-24: "If I'm far away from the person I need to
// pick up, then you just don't need to pick the person up"; his pictures: the marker still up 1.9 and 2.4 miles away).
// Pure: no DOM, no clock.
export const PICKUP_LEFT = 400; // m farther than the car has been to the rider on this trip: a quarter of a mile

/** One look. near: what the last look gave (null at the start); trip: the booking's id; metres: car to rider. Gives { near, left }. */
export function stepPickup(near, { trip, metres }) {
  const least = near?.trip === trip ? Math.min(near.least, metres) : metres;
  return { near: { trip, least }, left: metres > least + PICKUP_LEFT };
}
