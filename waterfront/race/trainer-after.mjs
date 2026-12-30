// A trainer rider after the finish (issue 872): the race steering keeps the car on the course's run-out at an easy pace and
// stops it near the run-out's end, instead of the watts driving it straight on (MacBook test, 2026-12-30: at 320 W after the
// opening race the car ran onto the Marina Green shore and the player was on foot 11 s after the line).

export const AFTER_RACE = Object.freeze({
  easy: 13,       // m/s (about 30 mph): the run-out's pace
  decel: 3,       // m/s^2: the stop near the run-out's end comes in at this
  margin: 12,     // m short of the run-out's end
  offCourse: 25,  // m: a car farther off the course is the rider's own again
  lineSlack: 15,  // m: the rider's own crossing (a race left or won by the field with the rider far back gets no run-out)
});

/** The cruise after the line: the legs' speed, no more than the easy pace, and down to 0 at the run-out's end. */
export function afterRaceCruise(cruise, left) {
  const stop = left > 0 ? Math.sqrt(2 * AFTER_RACE.decel * left) : 0;
  return Math.max(0, Math.min(cruise, AFTER_RACE.easy, stop));
}
