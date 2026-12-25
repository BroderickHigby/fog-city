// The one table of street objects a car can move: what each weighs, how big it is, where its weight
// sits. Everything that reacts to a hit (knocks.mjs) reads its numbers here, so a cone, a cafe table and
// a loaded market stall differ only by their row.
//
//   kg    weight, loaded as it stands in the street
//   size  [width, height, depth] in metres, in the object's own frame
//   low   how high its center of mass sits, as a share of its height (a pedestal bin is bottom heavy,
//         a canopy is all roof)
//
// Weights are typical catalog weights of the real things: a 28 in traffic cone 7 lb, a steel litter bin
// about 100 lb, a 6 ft bench 150 to 200 lb, a cafe table with two chairs about 100 lb, a 10 ft pop-up
// canopy with leg weights about 90 lb, a full fruit crate 40 lb.
// What is bolted to the ground (planters, cabinets, bus shelters, hydrants) weighs here what the car feels
// of it: enough to slow it, never to stop it. Not here, because they stop a car: bollards. Trees, signs, lamp and signal posts have their weights in src/sim/props.ts and
// break above a speed (breakable-props.mjs); parked cars have theirs in street-vehicles.mjs.

const row = (kg, size, low = 0.45) => Object.freeze({ kg, size: Object.freeze(size), low });

export const WEIGHTS = Object.freeze({
  // Street furniture (street-furniture-kit, street-furniture-layer)
  'litter-bin': row(45, [0.62, 1.02, 0.62], 0.42),
  // (what falls out of a struck bin: knocks.mjs spillOf, drawn by spill-view.js)
  'spill-bag': row(1.6, [0.34, 0.26, 0.3], 0.4),
  'spill-cup': row(0.02, [0.09, 0.13, 0.09], 0.5),
  'spill-box': row(0.12, [0.3, 0.06, 0.3], 0.5),
  'spill-paper': row(0.03, [0.14, 0.11, 0.12], 0.5),
  bench: row(70, [1.83, 0.84, 0.66], 0.45),
  'bench-city': row(65, [1.6, 0.84, 0.66], 0.45),
  'bench-promenade': row(90, [2.2, 0.84, 0.7], 0.45),
  'news-rack': row(35, [0.52, 1.12, 0.46], 0.5),
  'news-rack-row': row(120, [2.0, 1.12, 0.46], 0.5),
  'bike-rack': row(25, [0.76, 0.92, 0.1], 0.5),
  'bike-rack-u': row(30, [0.8, 0.92, 0.1], 0.5),
  'bike-rack-ring': row(15, [0.45, 0.92, 0.1], 0.5),
  // Bike share (bike-share-layer.js): a city bike about 45 lb, an electric one 70 lb; a row of docks on its steel plates
  'share-bike': row(24, [0.6, 1.08, 1.75], 0.45),
  'bike-dock-row': row(340, [7.5, 1.05, 0.5], 0.3),
  'planter-concrete': row(300, [1.22, 0.9, 1.22], 0.4),
  'utility-cabinet': row(160, [1.1, 1.3, 0.6], 0.45),
  'signal-cabinet': row(180, [0.8, 1.6, 0.7], 0.45),
  'bus-shelter': row(420, [4.3, 2.6, 1.6], 0.45),
  hydrant: row(90, [0.42, 0.79, 0.42], 0.4),
  cone: row(3.6, [0.36, 0.72, 0.36], 0.25),
  // A small delivery robot of the street events, about 30 lb, its battery low between the wheels (street-events/actors/robots.js)
  'street-robot': row(14, [0.62, 0.78, 0.72], 0.38),
  // The same robot in a 7 ft bowling pin costume of foam, its weight in the belly: struck at the foot it goes over the hood (actors/pins.js)
  'street-pin': row(16, [0.8, 2.13, 0.8], 0.42),
  // Cafe patios (patio-layer)
  'bistro-set': row(45, [1.7, 0.87, 0.61], 0.5),
  'cafe-set': row(55, [1.65, 0.84, 1.65], 0.5),
  'chess-table': row(80, [0.8, 0.85, 1.8], 0.45),
  'sandwich-board': row(9, [0.62, 0.94, 0.47], 0.4),
  'flamingo-shades': row(3, [0.11, 0.87, 0.51], 0.5),
  'patio-heater': row(40, [0.81, 2.28, 0.81], 0.35),
  'ai-barista-kiosk': row(260, [1.4, 2.16, 0.88], 0.42),
  'kombucha-cart': row(180, [1.72, 1.35, 0.68], 0.45),
  'group-cafe-pair': row(90, [3.94, 0.94, 0.76], 0.5),
  'group-restaurant-row': row(150, [6.43, 0.84, 0.7], 0.5),
  'group-bar-corner': row(130, [3.83, 2.24, 0.82], 0.3),
  // (a timber deck with planters: moves, but hardly)
  'group-parklet-umbrellas': row(900, [5.06, 2.83, 2.74], 0.25),
  'group-picnic-yard': row(260, [5.29, 3.2, 1.95], 0.2),
  'group-tech-cafe': row(330, [5.99, 2.16, 1.5], 0.35),
  patio: row(45, [1.6, 0.87, 0.8], 0.5),
  // A step van with a coffee bar in it, about 8,800 lb (marina-trail/run-club.js): more than twice the car
  'coffee-truck': row(4000, [2.24, 3.3, 6.57], 0.33),
  // A steel crab counter with full pots, a sign and an awning (wharf-west/jefferson.js)
  'crab-stand': row(320, [3.6, 2.95, 1.05], 0.3),
  // Farmers market food stalls (promenade/ferry-stalls.js)
  'stall-canopy': row(42, [2.9, 3.1, 2.9], 0.68),
  'stall-table': row(75, [2.54, 0.79, 0.8], 0.55),
  'stall-tray': row(14, [0.47, 0.24, 0.69], 0.4),
  'stall-crate': row(18, [0.65, 0.28, 0.49], 0.45),
});

/** An object with no row: a 40 kg box of about a news rack's size. */
export const UNKNOWN = row(40, [0.7, 0.9, 0.7]);
export const weightOf = (kind) => WEIGHTS[kind] ?? UNKNOWN;
/** Heavy enough that the car feels it as a crash (its springs, the crash sound): 100 lb. */
export const HEAVY_KG = 45;

/**
 * Where an object of this size stands, as circles along its longer side: what the car must reach to strike
 * it. (x, z) is its center and yaw its turn about +y.
 */
export function footprint(x, z, yaw, [w, , d]) {
  const r = Math.max(0.08, Math.min(w, d) / 2), long = Math.max(w, d) / 2 - r, n = Math.max(1, Math.ceil(long / Math.max(r, 0.25)) + (long > 0.05 ? 1 : 0));
  const [dx, dz] = w >= d ? [Math.cos(yaw), -Math.sin(yaw)] : [Math.sin(yaw), Math.cos(yaw)];
  const out = [];
  for (let i = 0; i < n; i++) { const a = n === 1 ? 0 : -long + (2 * long * i) / (n - 1); out.push({ x: x + dx * a, z: z + dz * a, r }); }
  return out;
}
