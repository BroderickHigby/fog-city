// The course whose street is baked: every 5 m its place, height, heading and the metres to both curbs (phone-route.mjs makes it).
// FC_COURSE names it (phone-course.mjs).
import { readCourse } from '../phone-course.mjs';

const files = readCourse();

/** { step, length, points: [[x, z, y, heading, left, right, lane], ...] } */
export const COURSE = files.race;
/** The part of the city's map that the race itself uses. */
export const RACE = files.data;

const CELL = 200, cells = new Map(), key = (i, j) => `${i},${j}`;
for (const [x, z] of COURSE.points) { const at = key(Math.floor(x / CELL), Math.floor(z / CELL)); if (!cells.has(at)) cells.set(at, []); cells.get(at).push([x, z]); }
/** Metres from the course (from 400 m on: far). */
export function fromCourse(x, z) {
  const i = Math.floor(x / CELL), j = Math.floor(z / CELL); let best = 1e9;
  for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) for (const p of cells.get(key(i + a, j + b)) ?? []) best = Math.min(best, Math.hypot(p[0] - x, p[1] - z));
  return best;
}
