// The Chinatown race (courses.mjs 'coit' on the ladder, and the start 'chinatown' on the same road): up Grant Ave to Pine St, over the top and
// down past Old St Mary's at California St, then Stockton St through North Beach. Three crossings stand a little proud of the
// street (course-grade.mjs tables, `lift`) and throw a car. Pure: no three.js, no DOM.
//
// How a level crossing throws a car is told in hills.mjs. Measured with the race taxi (start-jumps.spec-node.mjs), seconds in the air at 30,
// 37, 41.6, 45 and 53 m/s (67, 83, 93, 101 and 119 mph):
//   Pine 0, .6, .85, 1.0, 1.2 · California .2, .65, .7, .7, .75 · Columbus .4, .7, .85, .85, 1.0. It loses less than 3% of its
//   speed on any landing.

export const CHINATOWN_GRADE = Object.freeze({
  // (to Telegraph Hill Blvd only: the boulevard keeps its own grade, city-surfaces/telegraph)
  to: 2078,
  // [from, to, sigma]: the crossing where the hill gives way under a car at 120 mph, softer
  crests: Object.freeze([Object.freeze([500, 575, 24])]),
  // [s, half, ramp, lift]
  tables: Object.freeze([[320, 6, 20, .8], [440, 6, 20, 1.25], [1388, 6, 20, 1.6]].map((t) => Object.freeze(t))),
});

/** The jumps, by route metre (the lip): the drivers plan no braking in the air (courses.mjs airSpans). */
export const CHINATOWN_JUMPS = Object.freeze([
  Object.freeze({ s: 326, name: 'Grant Ave at Pine St' }),
  Object.freeze({ s: 446, name: 'Grant Ave at California St' }),
  Object.freeze({ s: 1394, name: 'Stockton St at Columbus Ave' }),
]);
