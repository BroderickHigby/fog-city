// The California Street race (courses.mjs 'california'; owner, 2026-12-25: "let's do a California Street ... race as well"): from Fillmore
// St past Lafayette Park, down to Van Ness Ave, over the top of Nob Hill and down eight blocks to the bay. Pure: no three.js, no DOM.
//
// How a crossing throws a car is told in hills.mjs: the cross streets on the way down are kept level, as the real ones are. Powell
// St has the grade of the California jump (california-jump/crest.mjs CAL_CREST), so that jump stays as it was. Measured with the race taxi
// (california.spec-node.mjs), seconds in the air at 30, 37, 45 and 53 m/s (67, 83, 101 and 119 mph):
//   Gough .6, .8, 1.0, 1.2 · Franklin .3, .5, .7, .9 · Mason .3, .5, .7, .9 · Powell .95, 1.2, 1.4, 1.6 ·
//   Stockton .7, 1.0, 1.3, 1.45 · Grant .7, .85, 1.0, 1.1 · Kearny 0, .25, .5, .5. It loses less than 5% of its speed on any landing.

export const CALIFORNIA_GRADE = Object.freeze({
  // (the sidewalks keep the street's grade, as in hills.mjs)
  kerb: 3,
  // [from, to, sigma]: the foot of the climb at Hyde St and the edge past it, softer
  crests: Object.freeze([Object.freeze([1440, 1500, 22]), Object.freeze([1725, 1780, 22])]),
  // [s, half, ramp]: Franklin, Mason, Powell, Stockton, Grant and Kearny, level for `half` m either side
  tables: Object.freeze([[880, 8, 16], [2054, 7, 18], [2200, 14, 8], [2348, 7, 18], [2489, 7, 18], [2624, 7, 18]].map((t) => Object.freeze(t))),
});

/** The jumps, by route metre (the lip): the drivers plan no braking in the air (courses.mjs airSpans).
 * `before`: the level road before the lip, longer than the others' at Powell St (courses.spec-node.mjs). */
export const CALIFORNIA_JUMPS = Object.freeze([
  Object.freeze({ s: 755, name: 'California St at Gough St' }),
  Object.freeze({ s: 887, name: 'California St at Franklin St' }),
  Object.freeze({ s: 2061, name: 'California St at Mason St' }),
  Object.freeze({ s: 2214, before: 40, name: 'California St at Powell St' }),
  Object.freeze({ s: 2355, name: 'California St at Stockton St' }),
  Object.freeze({ s: 2496, name: 'California St at Grant Ave' }),
  Object.freeze({ s: 2631, name: 'California St at Kearny St' }),
]);
