// The small public and club buildings on the Marina and Crissy Field shore, west of Marina Green
// to East Beach, plus the Marina Green restroom. Each replaces the DataSF record it stands on; the
// LiDAR "-tower" parts of two records are trees and roof peaks, not towers, and are dropped.
// Coordinates: Fog City metres (src/geo/project.ts). Footprints are the shipped records
// (world.colliders.bin, DataSF Building Footprints ynuv-fyni, PDDL); the spec checks each vertex.
// Heights are metres above the building's floor. Sources: SOURCES.md, "Marina and Crissy Field shore".

/** St. Francis Yacht Club, 99 Yacht Road (1928, rebuilt after the 1976 fire). */
export const ST_FRANCIS = Object.freeze({
  id: 'st-francis-yacht-club',
  replaces: ['201006.0000571', '201006.0000571-tower'],
  footprint: [[-4630.05, -1325.11], [-4630.92, -1330.53], [-4663.91, -1325.26], [-4663.09, -1320.18], [-4660.6, -1320.57], [-4660.05, -1318.6], [-4662.76, -1318.18], [-4661.83, -1312.33], [-4666.04, -1311.61], [-4667.33, -1319.35], [-4664.98, -1319.72], [-4666.62, -1329.93], [-4681.25, -1327.6], [-4680.99, -1325.99], [-4699.58, -1322.93], [-4699.87, -1324.7], [-4714.49, -1322.36], [-4712.85, -1312.14], [-4710.69, -1312.49], [-4709.12, -1303.11], [-4710.34, -1302.9], [-4709.72, -1299.29], [-4708.51, -1299.49], [-4707.71, -1294.69], [-4700.05, -1295.95], [-4699.09, -1289.61], [-4679.21, -1292.52], [-4677.54, -1281.76], [-4667.08, -1283.38], [-4667.56, -1286.42], [-4662.07, -1287.28], [-4662.74, -1291.38], [-4657.26, -1292.25], [-4656.17, -1285.43], [-4653.08, -1285.93], [-4652.86, -1284.44], [-4647.28, -1285.34], [-4647.5, -1286.82], [-4627.72, -1289.99], [-4627.5, -1288.54], [-4621.93, -1289.43], [-4622.15, -1290.89], [-4618.75, -1291.43], [-4620.9, -1305], [-4619.44, -1305.23], [-4622.7, -1326.19]],
  /** Frame: origin mid-building, +s east along the bay front, +t north (toward the bay). */
  origin: [-4690, -1305], axis: [32.99, -5.27],
  eave: 7.4, ridge: 11.6,
});

/** Golden Gate Yacht Club, 1 Yacht Road, on the West Harbor breakwater. */
export const GOLDEN_GATE_YC = Object.freeze({
  id: 'golden-gate-yacht-club',
  replaces: ['201006.0006494'],
  footprint: [[-4319.98, -1364.79], [-4318.6, -1358.33], [-4317.12, -1358.61], [-4316.76, -1356.73], [-4318.04, -1356.47], [-4315.46, -1343.58], [-4291.52, -1348.09], [-4295.21, -1369.04]],
  /** Origin the south-west corner on the harbor side, +s east, +t north (toward the bay). */
  origin: [-4315.46, -1343.58], axis: [23.94, -4.51],
  /** The club stands on a concrete platform at the breakwater's top. */
  platform: 1.6, storey: 3.25, top: 9.7,
});

/** Crissy Field East Beach restrooms and changing rooms, at the corner of the East Beach lot. */
export const EAST_BEACH_RESTROOMS = Object.freeze({
  id: 'east-beach-restrooms',
  replaces: ['201006.0013330', '201006.0013330-tower'],
  corners: { nw: [-4840.38, -1216.25], ne: [-4824.18, -1218.26], se: [-4821.85, -1200.9], sw: [-4838.58, -1198.15] },
  eave: 3.2, ridge: 5.6,
});

/** The Crissy Field Center building at East Beach (2010): linked one-storey pavilions with solar roofs. */
export const CRISSY_CENTER = Object.freeze({
  id: 'crissy-field-center-east-beach',
  replaces: ['201006.0003626'],
  footprint: [[-4875.45, -1165.19], [-4877.13, -1166.38], [-4880.24, -1162.07], [-4878.47, -1160.8], [-4880.19, -1158.3], [-4876.07, -1155.35], [-4877.75, -1153], [-4879.41, -1154.17], [-4884.94, -1146.45], [-4883.27, -1145.27], [-4885.84, -1141.68], [-4887.43, -1142.83], [-4892.98, -1135.18], [-4891.33, -1134], [-4893.99, -1130.27], [-4895.54, -1131.37], [-4901.05, -1123.73], [-4899.47, -1122.61], [-4901.19, -1120.2], [-4891.75, -1113.57], [-4890.03, -1115.88], [-4887.16, -1113.84], [-4881.65, -1121.49], [-4882.39, -1122.02], [-4879.75, -1125.7], [-4879.04, -1125.19], [-4873.49, -1132.84], [-4874.24, -1133.38], [-4871.64, -1137.02], [-4871.01, -1136.57], [-4865.48, -1144.3], [-4868.39, -1146.36], [-4866.71, -1148.71], [-4870.99, -1151.71], [-4869.24, -1154.21], [-4866.29, -1152.11], [-4863.18, -1156.43], [-4866.17, -1158.57], [-4864.5, -1160.96], [-4873.84, -1167.52]],
  /** Origin the south-west end, +s north-east along the pavilions, +t to the north-west. */
  origin: [-4896.4, -1117.6], axis: [0.5797, -0.8148],
  wall: 4.5, parapet: 5.0,
  /** Pavilions [s0, s1, t0, t1, solar]: the three southern ones carry the solar arrays (orthophoto). */
  pavilions: [[2.3, 11.7, -9.7, 7.3, true], [16.3, 25.7, -9.7, 7.4, true], [30.2, 39.7, -9.7, 7.4, true], [42.6, 53.8, -4.5, 12.6, false]],
  /** Glazed links with the entry canopies: [s0, s1, t of the south-east wall]. */
  entries: [[11.7, 16.3, -8.9], [25.7, 30.2, -8.9]],
});

/** Little Marina Green restrooms, beside the cypress row at the west end of Marina Boulevard. */
export const LITTLE_GREEN_RESTROOMS = Object.freeze({
  id: 'little-marina-green-restrooms',
  replaces: ['201006.0018728'],
  footprint: [[-4815.47, -1120.49], [-4799.04, -1122.71], [-4800.39, -1135.01], [-4801.1, -1136.68], [-4816.34, -1134.69]],
  corners: { nw: [-4816.34, -1134.69], ne: [-4800.75, -1135.85], se: [-4799.04, -1122.71], sw: [-4815.47, -1120.49] },
  /** The tile-roofed hall covers the west part; a flat-roofed wing (`wingWidth` wide) the east. */
  wingWidth: 4.2, eave: 3.4, ridge: 6.0,
});

/** The East Beach picnic area building (a low service building with a grey gable roof). */
export const PICNIC_BUILDING = Object.freeze({
  id: 'east-beach-picnic-building',
  replaces: ['201006.0116536'],
  footprint: [[-5112.76, -1133.86], [-5120.09, -1120.06], [-5119.24, -1119.44], [-5119.97, -1117.35], [-5118.95, -1119.23], [-5115.23, -1116.52], [-5106.32, -1129.19]],
  corners: { nw: [-5120.09, -1120.06], ne: [-5115.23, -1116.52], se: [-5106.32, -1129.19], sw: [-5112.76, -1133.86] },
  eave: 2.9, ridge: 4.7,
});

/** Marina Green restrooms, at the east lot beside the trees. */
export const MARINA_GREEN_RESTROOMS = Object.freeze({
  id: 'marina-green-restrooms',
  replaces: ['201006.0142539'],
  footprint: [[-3600.52, -1215.14], [-3601.44, -1214.08], [-3599.33, -1212.63], [-3598.27, -1213.55], [-3596.15, -1211.97], [-3591.25, -1219.37], [-3598.93, -1225.19], [-3603.96, -1217.92]],
  corners: { nw: [-3603.96, -1217.92], ne: [-3598.93, -1225.19], se: [-3591.25, -1219.37], sw: [-3596.15, -1211.97] },
  eave: 3.4, ridge: 5.9,
});

export const SHORE_BUILDINGS = Object.freeze([ST_FRANCIS, GOLDEN_GATE_YC, EAST_BEACH_RESTROOMS, CRISSY_CENTER, LITTLE_GREEN_RESTROOMS, PICNIC_BUILDING, MARINA_GREEN_RESTROOMS]);

/**
 * Culling sites (centre, radius and `far`, the draw distance past the edge, in metres) and which
 * buildings each holds. The clubs read from Fort Mason and the Presidio; the one-storey park
 * buildings are a few pixels past 1.3 km, so they stop there (still drawn from 800 m in the air).
 */
export const SHORE_SITES = Object.freeze({
  'yacht-clubs': { centre: [-4500, -1330], radius: 260, far: 2400, buildings: [ST_FRANCIS.id, GOLDEN_GATE_YC.id] },
  'east-beach': { centre: [-4930, -1150], radius: 230, far: 1300, buildings: [EAST_BEACH_RESTROOMS.id, CRISSY_CENTER.id, LITTLE_GREEN_RESTROOMS.id, PICNIC_BUILDING.id] },
  'green-restrooms': { centre: [-3598, -1218], radius: 30, far: 1300, buildings: [MARINA_GREEN_RESTROOMS.id] },
});

/** Every DataSF record the shore buildings replace, and the site that replaces it. */
export const SHORE_REPLACES = Object.freeze(Object.fromEntries(Object.entries(SHORE_SITES).flatMap(([site, s]) =>
  SHORE_BUILDINGS.filter((b) => s.buildings.includes(b.id)).flatMap((b) => b.replaces.map((id) => [id, site])))));

/** Window light by weather id (0 day .. 1 night), for the light_* window material. */
export const SHORE_NIGHT = Object.freeze({ night: 1, 'blue-hour': 0.85, dusk: 0.55, fog: 0.35, golden: 0.2, morning: 0.08, clear: 0 });
/** The same from the lamps id alone, when the caller passes no weather. */
export const SHORE_NIGHT_BY_LAMPS = Object.freeze({ dusk: 0.55, fog: 0.35, clear: 0 });
