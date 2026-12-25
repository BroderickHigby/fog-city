// The opening race of each start (sticky/opening-starts.mjs) as a course definition (courses.mjs). The Ferry Building's is
// OPENING_COURSE itself. Any other is one of the ladder's courses run as an opening race: the player on the
// menu's own grid place, a field spread for a new player, no traffic and no parked cars on it, no level and no stake. It has
// an id of its own, so its times and ghosts are not mixed with the ladder race on the same streets. Pure.
import { COURSES, START_COURSES } from './courses.mjs';
import { OPENING_COURSE } from '../sticky/opening-course.mjs';
import { FERRY_START, OPENING_STARTS } from '../sticky/opening-starts.mjs';

const ID = 'opening-';
export function openingDef(start = FERRY_START) {
  const at = OPENING_STARTS[start] ?? OPENING_STARTS[FERRY_START];
  if (at.course === OPENING_COURSE.id) return OPENING_COURSE;
  const { level, ...def } = [...COURSES, ...START_COURSES].find((c) => c.id === at.course);
  void level;
  return Object.freeze({ ...def, id: ID + at.course, opening: true, openingAt: start, firstMean: at.mean });
}

/** The courses of a page that opened at `start`: the list, and its opening race when that is not on it. */
export const coursesWith = (start) => { const def = openingDef(start); return COURSES.includes(def) ? COURSES : [...COURSES, def]; };
