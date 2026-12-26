// The Marina small craft harbor edges that harbor-grade builds: the sea walls, the promenade and
// walkway each wall carries, the harbor lots behind them and the lot entrances.
//
// Coordinates: Fog City metres (src/geo/project.ts: origin the Ferry Building clock tower, +x east,
// +z south). Every wall runs with the land on the LEFT of travel, like boundary.json's shore lines.
//
// Sources (public domain, no Google, OSM or commercial map data):
//  - The water's edge was traced on the USDA FSA NAIP orthophoto that the harbor set uses
//    (../harbor/layout.mjs PHOTO: 0.75 m pixels over [-4840, -1650, -3180, -920]). The West Harbor
//    south wall is the first sustained open-water pixel run measured outward from Marina Blvd's
//    north kerb every 1.25 m, median-filtered over 12 m, smoothed over 12 m and simplified to 0.3 m.
//    The other walls were traced by hand on 2 m gridded crops; sun glint hides parts of the East
//    Harbor water, so those lines follow the outer edge of the shore rock band instead.
//  - SF Recreation and Parks lists Little Marina Green (Marina Green West, 2.2 acres, Yacht Road
//    and Old Mason Street) as a lawn: https://sfrecpark.org/890/Marina-Green---West-Little-Marina
//    No wall, deck or lot here touches it, Marina Green or the lawn west of Gashouse Cove.
//  - Street edges and widths are the game's own roads.json (DataSF).
// The traces, crops and measurements are in the QA folder named in README.md.
import { PHOTO } from '../harbor/layout.mjs';

export { PHOTO };

/**
 * Sea walls. `wall`: the top outer edge of the wall over the water, land on the left.
 * `land`: what the deck reaches inland to, nearest first along each station's inward normal:
 *   {kind:'kerb', edges, side}: the curb line of these roads.json edges (side +1: right of the
 *     edge's direction), the deck meeting the route's raised sidewalk;
 *   {kind:'line', points}: a traced lot edge.
 * `maxWidth`: the deck never reaches farther inland than this from the wall.
 * `levelProbe`: away from a kerb, the deck's level K is the highest ground within this many metres
 *   inland of its land edge (the lot plateau behind the bank the game's lattice slopes down).
 * `levelLot`: or take K from that lot's plateau, so the walkway stands one curb above the lot.
 * `ends`: 'return' closes that end with a wall face back to the land edge.
 * `endRail`: how far from the wall the railing across that end reaches; without it, the whole width.
 */
export const SITES = Object.freeze([
  Object.freeze({
    id: 'west',
    basin: 'West Harbor',
    label: 'Marina Blvd promenade and the inner basin east wall',
    wall: Object.freeze([
      [-4302.0, -1221.0], [-4302.0, -1192.0], [-4302.0, -1166.0], [-4304.2, -1161.6], [-4310.6, -1159.7],
      [-4315.5, -1159.3], [-4336.5, -1156.0], [-4346.6, -1155.6], [-4361.2, -1151.9], [-4371.1, -1150.5],
      [-4383.7, -1149.6], [-4398.2, -1146.1], [-4414.3, -1143.7], [-4420.5, -1143.2], [-4427.0, -1141.1],
      [-4437.0, -1140.1], [-4462.8, -1135.6], [-4475.4, -1134.6], [-4486.2, -1131.9], [-4499.8, -1129.6],
      [-4561.6, -1119.9], [-4569.1, -1119.3], [-4575.3, -1117.1], [-4597.7, -1114.3], [-4607.7, -1113.5],
      [-4621.1, -1110.3], [-4654.4, -1104.9], [-4677.9, -1101.4], [-4689.4, -1101.6],
    ].map(Object.freeze)),
    land: Object.freeze([
      Object.freeze({ kind: 'kerb', edges: Object.freeze(['c8706201', 'c8707201', 'c8708201']), side: 1 }),
      // The harbor lot beside the inner basin: a 4 m walkway along the wall, the lot behind it.
      Object.freeze({ kind: 'line', points: Object.freeze([[-4298.0, -1224.0], [-4298.0, -1152.0]].map(Object.freeze)) }),
    ]),
    maxWidth: 17,
    levelProbe: 10,
    ends: Object.freeze({ start: 'return', end: 'return' }),
    // The shore path runs on west from here: the railing across the end stops short of it.
    endRail: Object.freeze({ end: 3.9 }),
  }),
  Object.freeze({
    id: 'east',
    basin: 'East Harbor (Gashouse Cove)',
    label: 'Gashouse Cove west wall and the north lot wall',
    // Along the cove's west side the photo shows a rock band between the lot and the water, and the
    // harbor set's gangways (../harbor/layout.mjs) climb it to tops 8 to 12 m from their floating
    // feet. The wall stands at those tops (about 4 m into the lot's edge row), so every photographed
    // gangway lands on the coping within the harbor's 0.42 slope limit; the rock band becomes water.
    wall: Object.freeze([
      [-3546.5, -1138.0], [-3550.0, -1144.5], [-3554.5, -1160.0], [-3557.5, -1178.0], [-3560.0, -1195.0],
      [-3561.5, -1212.0], [-3561.8, -1230.0], [-3561.5, -1246.0], [-3563.5, -1259.0], [-3568.0, -1267.5],
      [-3578.0, -1271.0], [-3592.0, -1271.6], [-3626.0, -1271.6], [-3660.0, -1271.6],
    ].map(Object.freeze)),
    land: Object.freeze([]),
    maxWidth: 3.5,
    // The walkway sits one curb above the lot it borders (the lot's plateau, LOTS below). It ends at
    // x = -3660, where the game's coarse shore line (boundary.json, the sim's wall) turns inland.
    levelLot: 'gashouse-lot',
    ends: Object.freeze({ start: 'return', end: 'return' }),
  }),
]);

/**
 * Harbor lots, paved at street level (the road ribbon height) behind the walkways. `ring`: the lot
 * outline. `entrances`: driveway mouths where the neighbouring street's raised curb strip is cut so
 * cars reach the lot at street level; each is a polygon around the curb strip. `stalls`: rows of
 * painted stall dividers, each a base line and the side its stalls open to (toward), every 2.7 m.
 */
export const LOTS = Object.freeze([
  Object.freeze({
    id: 'west-harbor-lot',
    label: 'Harbor lot beside the West Harbor inner basin, off Marina Green Dr',
    ring: Object.freeze([
      [-4298.0, -1222.0], [-4298.0, -1158.0], [-4296.0, -1153.5], [-4284.6, -1153.5], [-4284.0, -1170.0],
      [-4286.0, -1186.0], [-4288.4, -1204.0], [-4290.7, -1222.0],
    ].map(Object.freeze)),
    entrances: Object.freeze([
      Object.freeze({ id: 'west-lot-north', ring: Object.freeze([[-4292.5, -1214.5], [-4283.5, -1215.5], [-4282.0, -1204.5], [-4291.0, -1203.5]].map(Object.freeze)) }),
      Object.freeze({ id: 'west-lot-south', ring: Object.freeze([[-4289.0, -1180.5], [-4279.5, -1181.5], [-4278.6, -1171.0], [-4288.2, -1170.0]].map(Object.freeze)) }),
    ]),
    stalls: Object.freeze([
      Object.freeze({ line: Object.freeze([[-4298.0, -1219.0], [-4298.0, -1161.0]].map(Object.freeze)), toward: Object.freeze([1, 0]) }),
    ]),
  }),
  Object.freeze({
    id: 'gashouse-lot',
    label: 'Gashouse Cove lot west of the East Harbor',
    ring: Object.freeze([
      [-3552.0, -1146.0], [-3556.2, -1160.0], [-3559.4, -1178.0], [-3562.0, -1195.0], [-3563.5, -1212.0],
      [-3563.8, -1230.0], [-3563.5, -1246.0], [-3565.3, -1257.5], [-3569.0, -1264.8], [-3578.5, -1268.6],
      [-3592.0, -1269.4], [-3660.0, -1269.4], [-3668.0, -1263.5], [-3702.0, -1263.5], [-3704.0, -1246.0],
      [-3690.0, -1233.0], [-3600.0, -1232.0],
      [-3586.0, -1226.0], [-3578.0, -1190.0], [-3573.0, -1160.0], [-3566.0, -1146.0],
    ].map(Object.freeze)),
    entrances: Object.freeze([
      Object.freeze({ id: 'gashouse-lot-west', ring: Object.freeze([[-3716.0, -1256.0], [-3704.0, -1257.0], [-3703.0, -1243.5], [-3715.0, -1242.5]].map(Object.freeze)) }),
    ]),
    stalls: Object.freeze([
      // Along the walkway, the cove side of the strip lot and the north lot.
      Object.freeze({ line: Object.freeze([[-3558.6, -1163.5], [-3561.0, -1178.5], [-3563.5, -1195.3], [-3565.0, -1212.0], [-3565.3, -1230.0], [-3565.0, -1243.0]].map(Object.freeze)), toward: Object.freeze([-1, 0]) }),
      Object.freeze({ line: Object.freeze([[-3586.0, -1266.5], [-3658.0, -1266.5]].map(Object.freeze)), toward: Object.freeze([0, 1]) }),
      // Along the lawn edge of the strip lot, and the north lot's middle and south rows.
      Object.freeze({ line: Object.freeze([[-3573.5, -1163.0], [-3578.0, -1190.0], [-3584.6, -1220.0]].map(Object.freeze)), toward: Object.freeze([1, 0]) }),
      Object.freeze({ line: Object.freeze([[-3600.0, -1250.5], [-3690.0, -1250.5]].map(Object.freeze)), toward: Object.freeze([0, -1]) }),
      Object.freeze({ line: Object.freeze([[-3600.0, -1250.5], [-3690.0, -1250.5]].map(Object.freeze)), toward: Object.freeze([0, 1]) }),
      Object.freeze({ line: Object.freeze([[-3604.0, -1233.6], [-3688.0, -1233.6]].map(Object.freeze)), toward: Object.freeze([0, -1]) }),
    ]),
  }),
]);
