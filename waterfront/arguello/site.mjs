// Arguello Boulevard from the Presidio to Golden Gate Park: the data. Pure, no three.js.
//
// 1. The Arguello Gate (1896), where Arguello leaves the Presidio at West Pacific Avenue. The Army's
//    grey sandstone gate is four piers with carved cubic capstones: two tall ones beside the roadway
//    (they once carried the iron gates) and two smaller ones beyond the sidewalks, with walls of
//    broken ashlar running out from the small piers. Each pier shows a different carved emblem on
//    its south face (the eagle, the Engineers' castle with "Essayons", ...).
//    Sources: Presidio Trust press releases (2008-06-09 "1890's Capstone Returns to Presidio's Arguello
//    Gate Wall" and "Presidio's Historic Arguello Gate Gets Facelift": "at Arguello Boulevard and West
//    Pacific Avenue", built 1896, sandstone piers, a different emblem on each pier's south face);
//    Stonesculpt's restoration page (customstonecarving.com/arguello-gate: "four piers with carved cubic
//    capstones", "the two smaller piers are flanked by random coursed broken ashlar walls extending
//    outward"); NPS National Register form for the Presidio (stone walls and entrances of 1896-1897).
//    Sizes are estimates from those descriptions: no measured drawing was found.
// 2. The line outside Arsicault Bakery, 397 Arguello (at Clement): park-life draws it (bakery-queue).
// 3. The real names of the small shops at Arguello and Clement, for the storefront signs.
//
// Frame: metres, +x east, +z south; headings clockwise from north (src/geo/project.ts).
import { offset } from '../marina-landmarks/geometry.js';

/** Arguello's centreline from West Pacific Ave south to Jackson St (roads.json edge c2413000). */
export const GATE_EDGE = Object.freeze({ id: 'c2413000', from: [-5781.21, 626.64], to: [-5791.21, 688.05] });
const L = Math.hypot(GATE_EDGE.to[0] - GATE_EDGE.from[0], GATE_EDGE.to[1] - GATE_EDGE.from[1]);
const U = [(GATE_EDGE.to[0] - GATE_EDGE.from[0]) / L, (GATE_EDGE.to[1] - GATE_EDGE.from[1]) / L];
/** Metres south of the West Pacific junction: past the fork, so the west wall's end and its sidewalk clear West Pacific's
 *  western leg, and past the apartment block on the east side (the east wall ends 4 m from it); 15 m short of the
 *  Jackson St junction at the Presidio's edge. */
export const GATE_S = 46;
/** Compass heading of southbound Arguello (out of the Presidio). */
export const GATE_HEADING = Math.atan2(U[0], -U[1]);
export const GATE_AT = Object.freeze([GATE_EDGE.from[0] + U[0] * GATE_S, GATE_EDGE.from[1] + U[1] * GATE_S]);

/** Road half width (two lanes and parking, roads.json widthM 11.4) and the 3 m sidewalk beyond it. */
export const ROAD_HALF = 5.7, SIDEWALK = 3;

/**
 * The piers, `across` metres to the right (west) of the centreline facing south. Tall piers stand at the
 * kerb, so the sidewalk passes between a tall and a small pier as the 1896 footways did.
 * plinth: square base; shaft: square body; cap: the carved cubic capstone; crown: the low pyramid on it.
 */
export const PIERS = Object.freeze([
  { id: 'west-tall', across: 6.6, tall: true, emblem: 'eagle' },
  { id: 'east-tall', across: -6.6, tall: true, emblem: 'castle' },
  { id: 'west-small', across: 9.9, tall: false, emblem: 'cannons' },
  { id: 'east-small', across: -9.9, tall: false, emblem: 'shield' },
]);
export const PIER_SIZES = Object.freeze({
  tall: { plinth: 1.5, plinthH: 0.55, shaft: 1.2, shaftH: 3.1, cap: 1.45, capH: 1.0, crownH: 0.35 },
  small: { plinth: 1.05, plinthH: 0.4, shaft: 0.85, shaftH: 1.85, cap: 1.05, capH: 0.72, crownH: 0.25 },
});
/** The broken-ashlar walls, from the outer face of each small pier outward: length, height, thickness. */
export const WALLS = Object.freeze([
  { side: 1, from: 9.9 + 0.55, length: 5.5, height: 1.05, thick: 0.55 },
  { side: -1, from: 9.9 + 0.55, length: 5.5, height: 1.05, thick: 0.55 },
]);

/** World [x, z] of a point `along` metres south of the gate line and `across` to the west. */
export function gatePoint(along, across) { return offset(GATE_AT[0], GATE_AT[1], GATE_HEADING, along, across); }

/** Each pier with its world centre and sizes. */
export function piers() {
  return PIERS.map((p) => { const [x, z] = gatePoint(0, p.across); return { ...p, x, z, size: PIER_SIZES[p.tall ? 'tall' : 'small'] }; });
}

/** Solid circles the car and walkers meet: one per pier, a row along each wall. */
export function gateSolids() {
  const out = piers().map((p) => ({ x: p.x, z: p.z, r: p.size.plinth * 0.62, kind: 'gate-pier', id: p.id }));
  for (const w of WALLS) {
    const n = Math.ceil(w.length / 0.5);
    for (let i = 0; i <= n; i++) { const [x, z] = gatePoint(0, w.side * (w.from + (w.length * i) / n)); out.push({ x, z, r: w.thick * 0.55, kind: 'gate-wall' }); }
  }
  return out;
}

/** Arsicault Bakery, 397 Arguello Blvd: its storefront record (storefronts.json) and the door it faces Arguello from. */
export const ARSICAULT = Object.freeze({ id: 'sf-0c89d01b946b', x: -5769.73, z: 1337.85, heading: 1.5191 });

/**
 * Real names for storefront records near Arguello and Clement that the map data leaves unnamed, each
 * matched to the record on the right side of the right block nearest the business's map position (Google Maps
 * listings fetched 2026-12-29). Only open businesses; The Golden Hour (147 Clement) and Public Land (201 Clement)
 * are left out: no record faces Clement on their side of the block.
 */
export const SHOP_NAMES = Object.freeze({
  'sf-bc29f812047f': { name: 'The Future Past', address: '12 Clement St', at: [37.783302, -122.4593671] },
  'sf-6c9a569bc311': { name: 'Foggy Notion', address: '124 Clement St', at: [37.7832431, -122.4606275] },
  'sf-960c93a1be29': { name: 'Park Life', address: '220 Clement St', at: [37.783202, -122.4616898] },
});
/** How far a named record may stand from the business's map position (the 100 block's record is 23 m off). */
export const NAME_REACH_M = 25;
/** Latitude and longitude to the game's metres (the same fit as park-life/places.mjs). */
export const toLocal = (lat, lon) => [(lon + 122.3937) * 88075.7734, -(lat - 37.7955) * 110992.5853];
/** { id: { name } } for the storefront sign layer. */
export function storefrontNames() { return Object.fromEntries(Object.entries(SHOP_NAMES).map(([id, s]) => [id, { name: s.name }])); }

/**
 * Temple Emanu-El, 2 Lake Street (Arthur Brown Jr., 1926), on the west side of Arguello north of Lake. Its
 * 150-foot dome is a tiled terracotta dome on a drum over the square sanctuary. The city data carries the
 * sanctuary as a square "tower" record that the city draws as a 44 m brick block: this draws the dome in its
 * place (the record keeps its collider) and the lower building stays as the data draws it.
 * Sources: Wikipedia / Wikidata Q5160642 (2 Lake Street, 1926, Byzantine Revival, outer dome height 150 ft);
 * The Architect's Newspaper 2026-01 ("domed terra-cotta roof, arches"); Architectural Record ("the solemnly
 * majestic dome that rises 150 feet"); DataSF Building Footprints record 201006.0000786-tower in
 * public/tiles/sf/world.colliders.bin (corners below, base 68.62 m, top 112.95 m).
 */
export const TEMPLE = Object.freeze({
  tower: '201006.0000786-tower',
  corners: [[-5802.44, 907.94], [-5803.77, 885.24], [-5826.47, 886.57], [-5825.14, 909.27]],
  base: 68.62, top: 112.95,
  /** The lower building's roof (record 201006.0000786): the sanctuary block rises from it. */
  roof: 87.17,
});
/** Centre, side length and turn (radians, of the first edge from +x toward +z) of the sanctuary square. */
export function templeSquare() {
  const c = TEMPLE.corners, cx = c.reduce((s, p) => s + p[0], 0) / 4, cz = c.reduce((s, p) => s + p[1], 0) / 4;
  const side = Math.hypot(c[2][0] - c[1][0], c[2][1] - c[1][1]);
  return { x: cx, z: cz, side, turn: Math.atan2(c[2][1] - c[1][1], c[2][0] - c[1][0]) };
}
/** Heights of the sanctuary block, drum, dome and lantern (metres above sea level), summing to the record's top. */
export function templeLevels() {
  const blockTop = TEMPLE.roof + 5.0, drumTop = blockTop + 4.2, lanternBase = TEMPLE.top - 3.7;
  return { blockTop, drumTop, domeTop: lanternBase, lanternTop: TEMPLE.top };
}

// Arsicault's line (waterfront/park-life, activity 'bakery-queue'). The group stands just outside the shop's east
// wall (x -5770.0 at the shop), facing south toward the door, with the door 1.05 m to its west. The line runs north
// along the wall, about 9 m, and ends before the building's north corner (z 1327.9). Clement St is at z 1366.
export const ARSICAULT_WALL_X = -5770.0;
export const ARSICAULT_LINE = Object.freeze({ at: [ARSICAULT_WALL_X + 1.05, ARSICAULT.z - 0.35], heading: Math.PI, lift: 0 });
