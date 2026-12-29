// The streets bake-road-bench.mjs lays level across their lanes (roads.json ids).
export const STREETS = Object.freeze([
  // Point Lobos Avenue round the Cliff House, down to the Great Highway
  'c10543000', 'c10544000', 'c6431101', 'c6431201',
  // Geary Boulevard from Saint Joseph's Avenue past Presidio and Masonic Avenues to Wood Street: its middle lanes
  // (c6105000) and the two streets beside them
  'c6105000', 'c6045101', 'c6045102', 'c6045201', 'c6045202', 'c6046101', 'c6046201',
  'c6047101', 'c6047102', 'c6047201', 'c6047202', 'c6047203',
  // Around Lone Mountain: Parker Avenue, and Masonic Avenue up from Geary
  'c10276000', 'c10277000', 'c8843101', 'c8843201', 'c8844101', 'c8844201',
]);

// Geary Boulevard runs under Presidio Avenue, Masonic Avenue and the store between them in a tunnel. The city's ground
// is one surface, with no room for a tunnel: the survey carried the middle lanes down into a cutting 5 m deep and then
// stood the ground over the tunnel in front of them as a wall, at both ends, with the corner of Geary and Presidio on its
// edge. A car (or a bike on a trainer, which has no reverse) drove into the cutting and could neither go on nor turn.
// The streets of a group lie at one height across all of their lanes, as Geary does at its crossings.
// spine: the street the others follow; reach: metres to a street of the group beside it; sigma: metres of smoothing along
// it; outside: metres past the curb of a street beside it where its height is measured
const GEARY = { group: 'geary', spine: 'c6105000', reach: 25, sigma: 9, outside: 3 };
export const FILL = Object.freeze(Object.fromEntries(['c6105000', 'c6045101', 'c6045102', 'c6045201', 'c6045202', 'c6046101', 'c6046201',
  'c6047101', 'c6047102', 'c6047201', 'c6047202', 'c6047203'].map(id => [id, GEARY])));
