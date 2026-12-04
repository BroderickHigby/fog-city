// Jefferson Street, Hyde to Powell, in a street frame: `x` is the east coordinate of a point on the
// road centreline (roads.json CNN 7455000..7460000) and `off` metres to the north (bay side, +) or
// south (-). The 11 m roadway leaves sidewalks from |off| 5.8 out to the building lines.
const CENTRE = [
  [-1657.92, -1456.76], [-1802.42, -1434.14], [-1946.69, -1411.17], [-2091.44, -1388.89],
  [-2115.22, -1385.05], [-2235.9, -1365.55], [-2381.86, -1341.91],
];
export const STREET = Object.freeze({west: -2381.86, east: -1657.92, half: 5.5});
export const CROSS = Object.freeze({powell: -1657.92, mason: -1802.42, taylor: -1946.69, jones: -2091.44, leavenworth: -2235.9, hyde: -2381.86});

/** [x, z, heading] of the street-frame point; heading is the compass bearing of east along the street. */
export function streetPoint(x, off = 0) {
  for (let i = 0; i < CENTRE.length - 1; i++) {
    const [ax, az] = CENTRE[i], [bx, bz] = CENTRE[i + 1];
    if ((x - ax) * (x - bx) > 0 && i < CENTRE.length - 2) continue;
    const t = (x - ax) / (bx - ax), cz = az + t * (bz - az);
    const ex = ax - bx, ez = az - bz, l = Math.hypot(ex, ez), ux = ex / l, uz = ez / l; // unit east
    // North is the left hand of east: (uz, -ux).
    return [x + uz * off, cz - ux * off, Math.atan2(ux, -uz)];
  }
}

// Sidewalk crab stands at Jefferson and Taylor (photographed 2015-2025): steel counters with
// steam pots, an iced display and a sign board. `face` turns the counter to the street.
export const CRAB_STANDS = Object.freeze([
  // West of Taylor the north sidewalk is 3.5 m deep: the stands back onto the restaurant fronts.
  {x: -1989, off: 8.25, sign: 'crabStand', len: 3.6},
  {x: -1981.6, off: 8.25, sign: 'freshCrab', len: 3.2},
  {x: -1974.6, off: 8.25, sign: 'stallNine', len: 3.6},
  {x: -1967, off: 8.25, sign: 'stallEight', len: 3.6},
  // East of Taylor they stand on the open corner plaza by the wharf sign.
  {x: -1927, off: 10.6, sign: 'chowder', len: 3.2},
  {x: -1919.5, off: 10.6, sign: 'cocktail', len: 2.8},
]);
// Wayfinding pylons, planters and bollards on the wide sidewalks (free depth measured on the
// collider pack: see the spec).
export const PYLONS = Object.freeze([{x: -2372, off: -8.2}, {x: -2112, off: 8.4}, {x: -1952, off: -8.4}, {x: -1795, off: 8.4}, {x: -1666, off: -8.2}]);
export const PLANTERS = Object.freeze([
  {x: -2280, off: 9.4}, {x: -2200, off: 9.4}, {x: -2150, off: 9.4}, {x: -2125, off: 9.2},
  {x: -2165, off: -9.6}, {x: -1870, off: 9.4}, {x: -1840, off: 9.4},
]);
export const PLANTER_R = .8;
export const BOLLARDS = Object.freeze([
  ...[-1, 1].flatMap((s) => [0, 1, 2, 3].map((k) => ({x: CROSS.taylor + s * (7.5 + k * 1.6), off: 6.4}))),
]);
export const BANNERS = Object.freeze([-2350, -2290, -2230, -2170, -2110, -2050, -1990, -1930, -1870, -1810, -1750, -1690].flatMap((x, i) => [{x, off: 6.3}, {x: x + 30, off: -6.3}]));

// Sidewalk lanes for walkers: [off, direction] on each side.
export const LANES = Object.freeze([[6.5, 1], [7.2, -1], [-6.7, -1], [-7.9, 1]]);
