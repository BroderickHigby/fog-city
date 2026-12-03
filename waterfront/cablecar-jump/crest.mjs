// The Hyde St crest at Chestnut St (owner's trailer storyboard, 2026-11-30: "the cable car coming up and then
// the taxi fly over the hill over it ... the car jumps 15 feet"). Pure: no three.js, no DOM.
//
// Where. Hyde St, the Powell-Hyde cable car line, northbound from Lombard St down to Francisco St. The real
// street falls about 17% from Lombard St to Chestnut St, crosses Chestnut St on a near-level table (the cross
// street), and falls about 20% on to Francisco St, the postcard block with Alcatraz behind the climbing cars.
// A car taken north over that table at speed leaves the road where the next block falls away. On the 10 m
// terrain lattice the crossing is a 5% slope, so it threw nothing: the grade (city-surfaces/course-grade.mjs
// `tables`) keeps the crossing level for HYDE_CREST.table[0] m either side of the Chestnut St node and joins
// it to the falling street by a short ramp (the lip), as the flat crossings of the real hills are made.
// The pavements take the street's grade out to `kerb` m past the edge (no ledge at the kerb).
//
// What it gives (crest.spec-node.mjs, the race taxi towed to the lip and then free on the throttle): about
// 4.4 m (14.5 ft) of air at 40 m/s (3.9 m at 37 m/s, 5.3 m at 45 m/s) over the uphill-bound (inbound) cable car on the first block, landing on
// Hyde St, upright, short of Francisco St.
import { buildItinerary, makeRoute } from '../route.mjs';
import { gradeCourse } from '../city-surfaces/course-grade.mjs';

export const HYDE_NODES = Object.freeze({ lombard: 'n25565000', chestnut: 'n25570000', francisco: 'n25571000', bay: 'n25577000' });

export const HYDE_CREST = Object.freeze({
  /** [half, ramp]: the crossing kept level `half` m either side of the Chestnut St node, ramps `ramp` m long. */
  table: Object.freeze([18, 8]),
  /** Pavement samples this far past the kerb take the street's grade (city-surfaces/course-grade.mjs `kerb`). */
  kerb: 5,
  /** Smoothing along the street, m (as the other courses: no lattice crease throws a car). */
  sigma: 15, slopeSigma: 20,
  /** The graded metres, from the Lombard St node and short of the Francisco St node. */
  margin: 12,
});

/** Hyde St northbound, Lombard St to Bay St, as a route (route.mjs makeRoute): s = 0 at the Lombard St node. */
export function hydeRoute(roads) {
  const it = buildItinerary(roads, [[HYDE_NODES.lombard, 'Hyde St at Lombard St'], [HYDE_NODES.chestnut, 'Hyde St at Chestnut St'],
    [HYDE_NODES.francisco, 'Hyde St at Francisco St'], [HYDE_NODES.bay, 'Hyde St at Bay St']]);
  const route = makeRoute(it);
  // (the crossings by their itinerary marks: districts carry the waypoint metres)
  const marks = Object.fromEntries(it.districts.map((d, i) => [['lombard', 'chestnut', 'francisco', 'bay'][i], d.s]));
  return { route, marks };
}

/** The grade options for the crest (city-surfaces/course-grade.mjs gradeCourse). */
export function crestOptions(marks, crest = HYDE_CREST) {
  return { from: marks.lombard + crest.margin, to: marks.francisco - crest.margin, keep: [], append: true, sigma: crest.sigma, slopeSigma: crest.slopeSigma,
    tables: [[marks.chestnut, crest.table[0], crest.table[1]]], kerb: crest.kerb };
}

/** The lip: route metre where the level crossing ends and the street falls away (northbound). */
export function lipMetre(marks, crest = HYDE_CREST) { return marks.chestnut + crest.table[0]; }

/** Grade the world's lattice at the crest (in place; world.mjs prepareWorld, after the race courses). */
export function gradeHydeCrest(world, roads, crest = HYDE_CREST) {
  const { route, marks } = hydeRoute(roads);
  return gradeCourse(world, route, crestOptions(marks, crest));
}
