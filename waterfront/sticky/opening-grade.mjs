// The north course grades the entire opening sprint. Keep the other carriageway
// smooth for the drive back without changing the northbound road or its grid.
import { buildItinerary, makeRoute } from '../route.mjs';
import { OPENING_COURSE } from './opening-course.mjs';
import { gradeCourse, GRADE } from '../city-surfaces/course-grade.mjs';

/**
 * Metres past the north carriageway's edge that stay the north course's ground: the kerb, the fill and
 * its fade, and 6 m more (the lattice is 10 m: the ground between samples is interpolated, so a sample
 * one cell out still shapes the ground a car meets at the edge). Checked both ways: at +1 the north
 * balance table changes (race/field.spec-node.mjs); at +11 the return keeps a 50 m/s^2 crease
 * (race/courses.spec-node.mjs).
 */
export const NORTH_REACH = GRADE.kerb + GRADE.fill + GRADE.fade + 6;
/** The north course's start: its grid and launch, its first `NORTH_START` m, keep their ground at any distance. */
export const NORTH_START = 150;

export function gradeOpeningReturn(world, roads, north) {
  // Follow the directed street graph back, rather than reversing the polyline
  // onto the wrong carriageway. Beach St already has the north course's grade.
  const lap = makeRoute(buildItinerary(roads, [...OPENING_COURSE.stops].reverse()));
  // (asked at the samples of the survey, also on a tile with level streets, so that two tiles agree on their edge)
  let restored = 0;
  const hold = (x, z) => {
    const n = north.nearest(x, z), held = n.s <= NORTH_START || n.dist <= north.street(n.s).width / 2 + NORTH_REACH;
    if (held) restored++;
    return held;
  };
  const r = gradeCourse(world, lap, { from: 300, to: lap.length, keep: [], append: true, sigma: 15, slopeSigma: 20, hold });
  return { ...r, restored };
}
