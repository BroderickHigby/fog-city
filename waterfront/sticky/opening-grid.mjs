// The opening race places the cab on Beach Street even when the player chooses Drive.
import { buildCourse } from '../race/courses.mjs';
import { gridSlots } from '../race/field.mjs';
import { OPENING_COURSE, openingWanted } from './opening-course.mjs';

export function prepareOpeningGrid(roads, params) {
  let wanted = openingWanted(params), course = null, grid = null;
  try {
    if (roads) { course = buildCourse(roads, OPENING_COURSE); grid = gridSlots(course)[3]; }
  } catch (error) { console.warn('Opening course unavailable', error); wanted = false; }
  return { wanted, course, grid };
}
