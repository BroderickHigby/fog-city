// The north course grades the entire opening sprint. Keep the other carriageway
// smooth for the drive back without changing the northbound road or its grid.
import { buildItinerary, makeRoute } from '../route.mjs';
import { OPENING_COURSE } from './opening-course.mjs';
import { gradeCourse, GRADE } from '../city-surfaces/course-grade.mjs';
import { setHeight } from '../../src/sim/world.ts';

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
  const r = gradeCourse(world, lap, { from: 300, to: lap.length, keep: [], append: true, sigma: 15, slopeSigma: 20 });
  const undo = [];
  let restored = 0;
  for (const entry of r.undo) {
    const [g, k, before] = entry, c = g.cellSizeM;
    const x = g.x0 + (k % g.nx) * c, z = g.z0 + Math.floor(k / g.nx) * c;
    const n = north.nearest(x, z);
    if (n.s <= NORTH_START || n.dist <= north.street(n.s).width / 2 + NORTH_REACH) { setHeight(g, k, before); restored++; }
    else undo.push(entry);
  }
  return { ...r, changed: undo.length, undo, restored };
}
