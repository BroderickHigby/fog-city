// The Twin Peaks race of the starts (courses.mjs START_COURSES 'twinpeaks'): over the top of the lookouts and down Portola Dr's long
// curves. The way down falls 6 to 8 feet in a hundred, too little to throw a car by itself, so four level places stand a little
// proud of it (course-grade.mjs tables, `lift`). Pure: no three.js, no DOM.
//
// How a level place throws a car is told in hills.mjs. Measured with the race taxi (start-jumps.spec-node.mjs), seconds in the air at 30,
// 37, 41.6, 45 and 53 m/s (67, 83, 93, 101 and 119 mph):
//   Twin Peaks Blvd .6, .65, .75, .7, .8 · above Kensington Way .65, .7, .75, .85, .95 · Dorchester Way .4, .65, .75, .75, .85 ·
//   Santa Clara Ave .5, .65, .7, .75, .8. It loses less than 3% of its speed on any landing.
// The last two stand on streets that are laid level (../road-level/): after a change here run the steps of its README.md, or they lie flat.
// Dorchester Way has the longest ramp: over a shorter one a car that drives by at 40 mph hops too (road-level.spec-node.mjs).

export const TWIN_PEAKS_GRADE = Object.freeze({
  // (a road cut into a hill: a wide shoulder, a lean of 6% at most, and the streets beside it keep their own ground)
  kerb: 13, spare: 8, sigma: 25, most: 9, bank: .06,
  // [s, half, ramp, lift]
  tables: Object.freeze([[2255, 6, 18, .9], [3435, 6, 18, 1.1], [3965, 6, 26, .9], [4295, 6, 22, 1.3]].map((t) => Object.freeze(t))),
});

/** The jumps, by route metre (the lip): the drivers plan no braking in the air (courses.mjs airSpans). */
export const TWIN_PEAKS_JUMPS = Object.freeze([
  Object.freeze({ s: 2261, name: 'Twin Peaks Blvd above Panorama Dr' }),
  Object.freeze({ s: 3441, name: 'Portola Dr above Kensington Way' }),
  Object.freeze({ s: 3971, name: 'Portola Dr at Dorchester Way' }),
  Object.freeze({ s: 4301, name: 'Portola Dr below Santa Clara Ave' }),
]);
