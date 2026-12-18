// The California St crest at Powell St (owner, 2026-12-01: "move the jump to California to Powell because you want
// to see the Bay Bridge in the back"). Pure: no three.js, no DOM.
//
// Where. California St eastbound from Mason St down to Grant Ave, the California line's street over Nob Hill. In
// the game's ground it falls about 10% from Mason St to Powell St (87.3 m to 73.0 m), crosses Powell St, and
// falls about 14% to Stockton St (52.4 m) and 16% on to Grant Ave: the street of the postcard picture, with the
// Bay Bridge at its foot. The grade (city-surfaces/course-grade.mjs `tables`) keeps the Powell St crossing level
// `table[0]` m either side of the node, as the flat crossings of the real hills are made, and joins it to the
// falling block by a ramp `table[1]` m long: the lip. A car taken east over it at speed leaves the road there.
// The pavements take the street's grade out to `kerb` m past the edge (no ledge at the kerb).
import { buildItinerary, makeRoute } from '../route.mjs';
import { gradeCourse } from '../city-surfaces/course-grade.mjs';

export const CAL_NODES = Object.freeze({ mason: 'n25073000', powell: 'n25002000', stockton: 'n24980000', grant: 'n24751000' });

export const CAL_CREST = Object.freeze({
  /** [half, ramp]: the crossing kept level `half` m either side of the Powell St node, ramps `ramp` m long. */
  table: Object.freeze([14, 8]),
  /** Pavement samples this far past the kerb take the street's grade. */
  kerb: 5,
  /** Smoothing along the street, m (no lattice crease throws a car). */
  sigma: 12, slopeSigma: 20,
  /** The graded metres: from the Mason St node plus `margin`, to the Grant Ave node less `margin`. */
  margin: 12,
});

/**
 * California St as a route (route.mjs makeRoute): eastbound, Mason St to Grant Ave, s = 0 at the Mason St node
 * (the grade's frame), or westbound (`west`), Grant Ave up to Mason St, s = 0 at the Grant Ave node.
 */
export function californiaRoute(roads, west = false) {
  const names = west ? ['grant', 'stockton', 'powell', 'mason'] : ['mason', 'powell', 'stockton', 'grant'];
  const it = buildItinerary(roads, names.map((k) => [CAL_NODES[k], 'California St at ' + k]));
  const route = makeRoute(it);
  const marks = Object.fromEntries(it.districts.map((d, i) => [names[i], d.s]));
  return { route, marks };
}

/** The grade options for the crest (city-surfaces/course-grade.mjs gradeCourse). */
export function crestOptions(marks, crest = CAL_CREST) {
  return { from: marks.mason + crest.margin, to: marks.grant - crest.margin, keep: [], append: true, sigma: crest.sigma, slopeSigma: crest.slopeSigma,
    tables: [[marks.powell, crest.table[0], crest.table[1]]], kerb: crest.kerb };
}

/** The lip: route metre where the level crossing ends and the street falls away (eastbound,  false), or where the
 *  climb from Stockton St reaches the level crossing (westbound, `west`: the climbing car leaves the road there at speed). */
export function lipMetre(marks, crest = CAL_CREST, west = false) { return west ? marks.powell - crest.table[0] : marks.powell + crest.table[0]; }

/** Grade the world's lattice at the crest (in place; world.mjs prepareWorld, after the Hyde St crest). */
export function gradeCaliforniaCrest(world, roads, crest = CAL_CREST) {
  const { route, marks } = californiaRoute(roads);
  return gradeCourse(world, route, crestOptions(marks, crest));
}
