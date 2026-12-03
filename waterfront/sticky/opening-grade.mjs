// S0: the opening course's ground grade, scoped to its own carriageway (coordinator, 2026-11-30: the
// north race keeps its ground). world.mjs grades each race course smooth after the north course
// (city-surfaces/course-grade.mjs, append: samples the north course graded stay). The opening course
// runs south on The Embarcadero beside the north course's northbound carriageway; samples the north
// grade looked at and left as they were (the median, the kerb strips, the Ferry Building grid) would
// otherwise take this course's grade, and the north race would drive on new ground. So after the
// opening grade every sample within the north carriageway's reach (its half width, the kerb, the fill and
// the fade), and every sample by the north course's start (its grid by the Ferry Building, where this
// course's run-out ends), is put back as it was; only the southbound carriageway keeps the smooth grade.
import { gradeCourse, GRADE } from '../city-surfaces/course-grade.mjs';

/**
 * Metres past the north carriageway's edge that stay the north course's ground: the kerb, the fill and
 * its fade, and 6 m more (the lattice is 10 m: the ground between samples is interpolated, so a sample
 * one cell out still shapes the ground a car meets at the edge). Checked both ways: at +1 the north
 * balance table changes (race/field.spec-node.mjs); at +11 the opening course keeps a 50 m/s^2 crease
 * (race/courses.spec-node.mjs).
 */
export const NORTH_REACH = GRADE.kerb + GRADE.fill + GRADE.fade + 6;
/** The north course's start: its grid and launch, its first `NORTH_START` m, keep their ground at any distance. */
export const NORTH_START = 150;

/**
 * Grade `lap` (the opening course's route) with `options` (world.mjs's), then put back every sample
 * the north route `north` reaches. Returns gradeCourse's { changed, maxRaise, maxDrop, undo } for the
 * samples kept, and `restored` (the samples put back).
 */
export function gradeOpening(world, lap, north, options) {
  const r = gradeCourse(world, lap, options);
  const undo = [];
  let restored = 0;
  for (const entry of r.undo) {
    const [g, k, before] = entry, c = g.cellSizeM;
    const x = g.x0 + (k % g.nx) * c, z = g.z0 + Math.floor(k / g.nx) * c;
    const n = north.nearest(x, z);
    if (n.s <= NORTH_START || n.dist <= north.street(n.s).width / 2 + NORTH_REACH) { g.heights[k] = before; restored++; }
    else undo.push(entry);
  }
  return { ...r, changed: undo.length, undo, restored };
}
