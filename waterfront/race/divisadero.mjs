// The hill race of the starts (courses.mjs START_COURSES 'divisadero'): up Divisadero St to the ridge at Broadway, over the top
// with the bay ahead, and down six blocks that fall 300 ft to the Marina. Pure: no three.js, no DOM.
//
// How a crossing throws a car is told in hills.mjs: each cross street on the way down is kept level, as the real ones are,
// so the block falling away past it throws a car. A block is 104 m long and falls about 16%. Measured with the race taxi
// (divisadero.spec-node.mjs), seconds in the air at 30, 37, 45 and 53 m/s (67, 83, 101 and 119 mph):
//   Broadway 0, .7, 1.1, 1.6 · Vallejo .7, 1.0, 1.3, 1.5 · Green .4, .5, .9, 1.0 · Union .7, 1.0, 1.35, 1.4 ·
//   Filbert .8, 1.2, 1.6, 1.6 · Greenwich 0, .2, .3, .35. It loses less than 5% of its speed on any landing.

export const DIVISADERO_GRADE = Object.freeze({
  // (the sidewalks keep the street's grade, as in hills.mjs)
  kerb: 3,
  // [from, to, sigma]: the ridge at Broadway, with its own Gaussian
  crests: Object.freeze([Object.freeze([1118, 1178, 9])]),
  // [s, half, ramp]: Vallejo, Green, Union, Filbert and Greenwich St, level for 7 m either side
  tables: Object.freeze([[1247, 7, 18], [1352, 7, 18], [1456, 7, 18], [1561, 7, 18], [1665, 7, 12]].map((t) => Object.freeze(t))),
});

/** The jumps, by route metre (the lip): the drivers plan no braking in the air (courses.mjs airSpans). */
export const DIVISADERO_JUMPS = Object.freeze([
  Object.freeze({ s: 1158, name: 'Divisadero St at Broadway' }),
  Object.freeze({ s: 1254, name: 'Divisadero St at Vallejo St' }),
  Object.freeze({ s: 1359, name: 'Divisadero St at Green St' }),
  Object.freeze({ s: 1463, name: 'Divisadero St at Union St' }),
  Object.freeze({ s: 1568, name: 'Divisadero St at Filbert St' }),
  Object.freeze({ s: 1672, name: 'Divisadero St at Greenwich St' }),
]);
