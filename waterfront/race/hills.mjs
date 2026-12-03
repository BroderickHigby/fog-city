// Course 5, Russian Hill (courses.mjs 'hills', owner's race queue 2026-11-30): "a hill course on the cable
// car streets, with jumps over the crests that feel like the famous San Francisco car chases". Pure: no
// three.js, no DOM.
//
// The lap: Bay St west from Taylor St (across Hyde St, the cable car line), south up Polk St, east up
// Filbert St, over the crest at Hyde St (the cable car line again) and down the steepest block in the city
// to Leavenworth St, on down Filbert St to Taylor St, and down Taylor St to the flat by the Wharf.
//
// How a crest throws a car. The ground is the 10 m terrain lattice; the course grade (city-surfaces/
// course-grade.mjs) smooths it along the carriageway. A car leaves the road where the road falls away
// faster than gravity pulls it down (speed^2 x curvature > g), and flies about 2 v k / g seconds over a
// change of grade k. The lap keeps four such places, set by measure (hills.spec-node.mjs):
//  - Bay St at Leavenworth St: the north course's own crest (course-grade.mjs GRADE.keep), as it is.
//  - Filbert St over Hyde St: the lip where the steepest block starts, its crest smoothed with its own
//    Gaussian (`crests`), so a car at race pace (37 m/s) flies about 0.7 s and a boosted one (45) 1.4 s.
//  - Filbert St at Leavenworth St, and Taylor St at Greenwich St: the cross street kept level (`tables`), as
//    the flat crossings of the real hills are, so the street falling away past it throws a car (the
//    Bullitt jumps): about 1 s at 40 m/s at Leavenworth, a short hop at Greenwich.
// The carriageway's lattice samples are too far apart on these narrow streets (Filbert St over Hyde is
// 7.8 m wide, one way), so the grade also takes the samples out to `kerb` metres past the edge: the
// pavements keep the street's grade, as they do on the real hills.

export const HILLS_GRADE = Object.freeze({
  kerb: 5,
  // (only on the hill streets, Filbert St and Taylor St: Bay St is the north course's, graded as it is)
  kerbSpan: Object.freeze([1250, 2320]),
  // [from, to, sigma]: route metres of the lap, the crest's own Gaussian (m)
  crests: Object.freeze([Object.freeze([1600, 1640, 12])]),
  // [s, half, ramp]: the crossing's lap metre, level for `half` m either side, ramps `ramp` m long
  tables: Object.freeze([Object.freeze([1699, 6, 25]), Object.freeze([2097, 9, 12])]),
});

/** The jumps of the lap, by lap metre (the lip): for the specs, the pictures and the race test driver. */
export const HILLS_JUMPS = Object.freeze([
  Object.freeze({ s: 290, name: 'Bay St at Leavenworth St' }),
  Object.freeze({ s: 1618, name: 'Filbert St over Hyde St' }),
  Object.freeze({ s: 1705, name: 'Filbert St at Leavenworth St' }),
  Object.freeze({ s: 2106, name: 'Taylor St at Greenwich St' }),
]);
