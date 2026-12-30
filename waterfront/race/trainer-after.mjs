// A trainer rider after the finish (issue 872): the race steering keeps the car on the course's run-out at an easy pace and
// stops it near the run-out's end, instead of the watts driving it straight on (MacBook test, 2026-12-30: at 320 W after the
// opening race the car ran onto the Marina Green shore and the player was on foot 11 s after the line).

export const AFTER_RACE = Object.freeze({
  easy: 13,       // m/s (about 30 mph): the run-out's pace
  decel: 3,       // m/s^2: the stop near the run-out's end comes in at this
  margin: 12,     // m short of the run-out's end
  offCourse: 25,  // m: a car farther off the course is the rider's own again
});

/** The cruise after the line: the legs' speed, no more than the easy pace, and down to 0 at the run-out's end. */
export function afterRaceCruise(cruise, left) {
  const stop = left > 0 ? Math.sqrt(2 * AFTER_RACE.decel * left) : 0;
  return Math.max(0, Math.min(cruise, AFTER_RACE.easy, stop));
}

/** Whether the run-out starts: only a race that ended on the line with the rider's own crossing recorded (a forfeit, a
 *  time-out or the field's DNF timer ending the race just short of the line gets none). */
export const afterRaceStarts = ({ how, crossed }) => how === 'line' && crossed === true;
