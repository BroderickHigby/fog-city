// The Fillmore Street race of the starts (courses.mjs START_COURSES 'fillmore'): past Japantown up to Broadway, over the edge, and down
// blocks that fall a foot in five to Cow Hollow and the Marina. Pure: no three.js, no DOM.
//
// How a crossing throws a car is told in hills.mjs. Measured with the race taxi (california.spec-node.mjs), seconds in the air at 30,
// 37, 45 and 53 m/s (67, 83, 101 and 119 mph):
//   Broadway .5, .6, 1.4, 1.8 · Vallejo .8, 1.2, 1.6, 1.75 · Green .6, .8, .95, 1.0 · Union 0, .2, .5, .5.

export const FILLMORE_GRADE = Object.freeze({
  // (the sidewalks keep the street's grade, as in hills.mjs)
  kerb: 3,
  // (a longer Gaussian than the other courses' 15 m: Geary Blvd's cut under the crossing and the short steps by Clay St throw a car)
  sigma: 25,
  // (Marina Blvd is the small phone race's street, which is baked: its ground stays)
  to: 2860,
  // [from, to, sigma]: the edge at Broadway, with its own Gaussian
  crests: Object.freeze([Object.freeze([1640, 1700, 12])]),
  // [s, half, ramp]: Vallejo, Green and Union St, level for 7 m either side
  tables: Object.freeze([1760, 1865, 1970].map((s) => Object.freeze([s, 7, 18]))),
});

/** The jumps, by route metre (the lip): the drivers plan no braking in the air (courses.mjs airSpans). */
export const FILLMORE_JUMPS = Object.freeze([
  Object.freeze({ s: 1672, name: 'Fillmore St at Broadway' }),
  Object.freeze({ s: 1767, name: 'Fillmore St at Vallejo St' }),
  Object.freeze({ s: 1872, name: 'Fillmore St at Green St' }),
  Object.freeze({ s: 1977, name: 'Fillmore St at Union St' }),
]);
