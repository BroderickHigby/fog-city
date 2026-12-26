// The sights a rider can ask to drive past ("the scenic way"): the Playground's photo sights (kinds/photo.mjs
// SIGHT, areas/ AREA_SIGHTS) that stand by a street a cab can take. Pure data: no DOM, no imports, so the loops'
// chunk carries no Playground code for it (sights.spec-node.mjs checks every place against the Playground's own).
//
// A sight counts as passed when the cab comes within `radius` metres of its point. The point is the middle of
// the thing (a dome, a tower, a row of houses), so a big one has a bigger radius: the distance from its point to
// the nearest drivable street in the game's roads (measured 2026-12-15) plus 25 m, and never under 60 m.
// Left out: sights that no street passes (Alcatraz, the bridges' middles, Baker Beach, Sutro Baths, Mount
// Davidson's cross), Sutro Tower (its road is a private drive), and the two sights that carry a company's name.
// `name` is the short name the HUD card and the rider say; x, z in the game's frame (metres, src/geo/project.ts).

/** id (a SIGHT or AREA_SIGHTS id): [short name, radius m, x, z]. */
const PASSABLE = Object.freeze({
  ferry: ['the Ferry Building', 70, 17.6, 0.0],
  transamerica: ['the Pyramid', 65, -801.5, 33.3],
  pier39: ['Pier 39', 72, -1418.0, -1465.1],
  wharfSign: ['the crab sign', 60, -2113.8, -1387.4],
  coit: ['Coit Tower', 60, -1065.7, -765.8],
  lombard: ['the Lombard bends', 60, -2201.9, -732.6],
  palace: ['the Palace of Fine Arts', 130, -4817.7, -821.3],
  conservatory: ['the Conservatory', 72, -5865.8, 2541.7],
  deYoung: ['the de Young', 100, -6605.7, 2663.8],
  spreckels: ['the Temple of Music', 60, -6596.9, 2852.5],
  cityHall: ['City Hall', 95, -2245.9, 1798.1],
  ladies: ['the Painted Ladies', 60, -3452.6, 2131.1],
  grace: ['Grace Cathedral', 70, -1743.9, 399.6],
  dragonGate: ['the Dragon Gate', 60, -1048.1, 532.8],
  stIgnatius: ['St. Ignatius', 62, -5178.0, 2216.5],
  peacePagoda: ['the Peace Pagoda', 60, -3184.8, 1157.7],
  stMarys: ['St. Mary\'s', 105, -2789.4, 1249.8],
  loneMountain: ['Lone Mountain', 135, -5145.4, 1778.1],
  cliffHouse: ['the Cliff House', 63, -10597.3, 1886.9],
  dutchWindmill: ['the Dutch Windmill', 60, -10192.1, 2780.4],
  grantPagodas: ['the pagoda roofs', 60, -1086.9, 337.4],
  missionDolores: ['Mission Dolores', 60, -2936.4, 3449.6],
  womensBuilding: ['the Women\'s Building murals', 60, -2519.0, 3773.7],
});

/** The passable sights: [{ id, name, x, z, radius }] in the game's frame (metres). */
export const SIGHTS = Object.freeze(Object.entries(PASSABLE).map(([id, [name, radius, x, z]]) => Object.freeze({ id, name, x, z, radius })));

/** A sight by id, or null. */
export const sightById = (id) => SIGHTS.find((s) => s.id === id) ?? null;
