// The calm ride for a trainer rider (issue 911): Crissy Field to Fort Point after the opening race is the cooldown after the effort
// (owner, 2026-12-30: "a chill game"). With nobody steering, the game steers along the ride's route as it does in a race (main.js
// trainerFare, race/autopilot.mjs), the legs set the speed up to an easy pace, and the car rolls to a stop at the passenger and at
// the drop by itself. The rider's own steering or brake takes over at once (trainer/index.js). Pure.

export const CALM = Object.freeze({
  easy: 13,     // m/s (about 30 mph): the cooldown's top pace
  decel: 2.5,   // m/s^2: the stop at the passenger and at the drop comes in at this
  margin: 3,    // m short of the stop's place along the street
  offRoute: 25, // m: a car farther off the ride's route is the rider's own (it was steered away)
});

/** The pace asked for: the legs' speed, no more than the easy pace, and down to 0 at the stop `left` m ahead. */
export function calmCruise(cruise, left) {
  const room = Math.max(0, left - CALM.margin);
  return Math.max(0, Math.min(cruise, CALM.easy, Math.sqrt(2 * CALM.decel * room)));
}
