// US 101 from the Golden Gate toll plaza through the Presidio to Richardson Avenue, and Highway 1 to the
// MacArthur Tunnel. The street data has these roads as lines with no heights, so they lay on the hills and
// crossed each other on one level. Here each carriageway gets the profile of a real road: `pvi` lists the
// points where the grade changes, [metres along the line, metres above the sea], joined by vertical curves.
//
// Built to the published figures of the Presidio Parkway: three lanes each way, a 10 ft outer shoulder,
// 16.5 ft of room under each structure, a high viaduct over Crissy Field's valley, two pairs of tunnels
// (Battery, 850 ft; Main Post, 1,020 ft) and the 1,300 ft MacArthur Tunnel. bake.mjs turns this into lines.mjs.

export const CLEAR_M = 4.5;     // room under a structure
export const DECK_M = .8;       // its thickness
export const COVER_M = 5.3;     // a tunnel's roof slab over its floor (4.7 m of room at the walls)
export const DRAWN_LIFT_M = .15; // the asphalt over the driven height, as on every street of the game

/** `street`, `join`: the end that meets a city street (no barrier there).
 *  `follow`: where two carriageways overlap, this line takes the other's height, from its start or end (or for so many metres). */
export const PLAN = [
  { id: 'south', name: 'US 101 south', main: true, lanes: 3, left: 7.3, right: 7.3, from: 400,
    edges: ['c19256000', 'c19259000', 'c19260000', 'c15178000', 'c15226000', 'c15221000'],
    pvi: [[400, 55], [690, 55], [840, 57], [1000, 52.6], [1690, 24], [1960, 16], [2190, 6.6], [2362, .1], [2650, .1], [2842, 9.5], [2882, 9.5], [3010, 3.5], [3180, 4.2], [3272, 5.5]],
    tunnels: [[1672, 1975], [2205, 2655]],
    // The lane for the Girard Road exit, from where Highway 1 joins to the end of the second tunnel.
    aux: { from: 1470, to: 2690, width: 3.6 } },
  { id: 'north', name: 'US 101 north', main: true, lanes: 3, left: 7.3, right: 7.3, to: 2905,
    edges: ['c15217000', 'c15220000', 'c15223000', 'c15225000', 'c19210000', 'c19209000', 'c19205000'],
    pvi: [[0, 5.7], [60, 5.2], [195, 3.5], [414, 9.5], [456, 9.5], [680, .1], [985, .1], [1080, 4.2], [1400, 17], [1620, 20], [2200, 47.3], [2440, 57], [2560, 56], [2640, 55], [2905, 55]],
    tunnels: [[682, 985], [1335, 1615]] },
  { id: 'one-south', name: 'Highway 1 south', join: 'end', lanes: 1, wide: { from: 330, lanes: 2 }, left: 3.7, right: 3.7,
    edges: ['c19277000', 'c19186000'],
    pvi: [[0, 53.9], [120, 48.9], [330, 40.3], [370, 40.3], [441, 44.6], [512, 49], [786, 64.2], [960, 74.5], [1000, 74.5], [1400, 64], [1600, 55.4], [1800, 44.6], [2131, 44.2]],
    tunnels: [[978, 1370]],
    follow: [['south', 'start']] },
  { id: 'one-north', name: 'Highway 1 north', join: 'start', lanes: 2, left: 3.7, right: 3.7,
    edges: ['c19185000', 'c15179000'],
    pvi: [[0, 44.2], [335, 44.6], [530, 55.4], [728, 64], [1129, 74], [1171, 74], [1345, 63], [1618, 49], [1690, 44.8], [1800, 38.6], [2008, 33.8]],
    tunnels: [[759, 1151]],
    follow: [['one-south', 'beside'], ['south', 'end']] },
  { id: 'one-to-north', name: 'Highway 1 to US 101 north', lanes: 1, left: 3.6, right: 3.6,
    edges: ['c19187000'],
    pvi: [[0, 45.3], [200, 35], [262, 34.8], [300, 36], [600, 56], [671, 57]],
    follow: [['one-north', 'start'], ['north', 'end']] },
  { id: 'to-one', name: 'US 101 to Highway 1', lanes: 1, left: 3.6, right: 3.6,
    edges: ['c15224000'],
    pvi: [[0, 34.7], [101, 39.2], [154, 41.6], [335, 41.4], [530, 40.3]],
    follow: [['north', 'start'], ['one-south', 'end', 110]] },
  { id: 'girard', name: 'Girard Road exit', lanes: 1, left: 3.6, right: 3.6,
    edges: ['c15222000'], street: 'end',
    // (the data has it leave inside the tunnel; it leaves the outer lane at the tunnel's end)
    points: { with: 'south', from: 2467, to: 2600, then: [[-5301, -837.5], [-5256, -833], [-5205, -823.5], [-5154.3, -806]] },
    pvi: [[0, .1], [183, .1], [240, 2.9], [320, 4.6]],
    follow: [['south', 'start']] },
  { id: 'marina-exit', name: 'Marina Boulevard exit', lanes: 1, left: 3.6, right: 3.6,
    edges: ['c15218000'], street: 'end',
    pvi: [[0, 3.6], [150, 4.4], [205, 3.6], [241, 4]],
    follow: [['north', 'start', 140]] },
  { id: 'marina-entry', name: 'Marina Boulevard to US 101 north', lanes: 1, left: 3.6, right: 3.6,
    edges: ['c15219000'], street: 'start',
    pvi: [[0, 4], [60, 3.6], [259, .3]],
    follow: [['north', 'end']] },
  { id: 'plaza-exit', name: 'Toll plaza exit', lanes: 1, left: 2.9, right: 2.9, edges: ['c19184000'], street: 'end', ground: true, follow: [['north', 'start']] },
  { id: 'plaza-entry', name: 'Toll plaza entry', lanes: 1, left: 2.9, right: 2.9, edges: ['c19196000'], street: 'start', ground: true, follow: [['north', 'end']] },
  { id: 'merchant-exit', name: 'Merchant Road exit', lanes: 1, left: 2.9, right: 2.9, edges: ['c19227000'], street: 'end', ground: true, follow: [['south', 'start']] },
  { id: 'merchant-entry', name: 'Merchant Road entry', lanes: 1, left: 2.9, right: 2.9, edges: ['c19241000'], street: 'start', ground: true, follow: [['south', 'end']] },
];

/** Streets that go below the highway in a dip of their own: [edge, height, metres along it from, to]. */
export const DIPS = [['c19445000', 48.9, 40, 110]];
/** Streets that cross the highway at its own height: [street, x, z, radius]. The bank there is so flat that a street can lie on it. */
export const CROSSINGS = [['c19939000', -7208, -1296, 70]];
/** Road edges drawn, driven and leveled here instead of on the ground as surveyed. */
export const EDGES = new Set(PLAN.flatMap(l => l.edges));
