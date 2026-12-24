// Placed data for the Marina landmarks. Every coordinate is Fog City metres (src/geo/project.ts:
// origin the Ferry Building clock tower, +x east, +z south). See SOURCES.md for each source.
//
//  - Footprints: DataSF Building Footprints (ynuv-fyni) as decoded from world.colliders.bin.
//    These are the records each landmark replaces in the city render (`replaces`).
//  - Fort Mason form, bays and materials: NPS, "San Francisco Port of Embarkation Historic
//    Structure Report" (Architectural Resources Group, 1991), pages 20-27.
//  - Pier aprons, the store's parking rows and the ball diamonds: measured on the USDA NAIP
//    orthophoto (public domain) in the frames given below.
//  - Courts, fields, play areas, fitness areas, gangways and the sea wall: survey.mjs (DataSF RPD
//    Functional Areas, PDDL).

/** Compass bearing (radians clockwise from north) of a direction (dx, dz). */
export const bearing = (dx, dz) => Math.atan2(dx, -dz);

/** A frame from an origin and a unit +s axis; +t is 90 degrees to the left of +s. */
export function frame(origin, axis) {
  const [ex, ez] = axis, len = Math.hypot(ex, ez);
  const e = [ex / len, ez / len], n = [e[1], -e[0]];
  return {
    origin, e, n,
    /** World [x, z] of frame coordinates (s, t). */
    at: (s, t) => [origin[0] + e[0] * s + n[0] * t, origin[1] + e[1] * s + n[1] * t],
    /** Frame coordinates [s, t] of a world point. */
    local: (x, z) => {
      const dx = x - origin[0], dz = z - origin[1];
      return [dx * e[0] + dz * e[1], dx * n[0] + dz * n[1]];
    },
    /** Compass bearing of +s and of +t. */
    sHeading: bearing(e[0], e[1]),
    tHeading: bearing(n[0], n[1]),
  };
}

// ---------------------------------------------------------------------------------------------
// Fort Mason Center: pier sheds 1-3 (Buildings 317, 319, 321), storehouses B-E (310, 312, 314,
// 315) and Building A (308, the former marine repair shop). Light-yellow painted concrete, red
// painted steel sash and doors; storehouses and Building A have straight-barrel mission tile.

/**
 * Pier sheds. Corners are the DataSF footprint (nw, ne, se, sw). `apron` widens the pier deck
 * beyond the shed walls [west, east, north] as measured on the photo. `southMax` stops Pier 1's
 * deck short of Building A's lean-to. Heights are metres above
 * the pier deck: wall top (eave), gable ridge and the roof monitor that runs along the ridge.
 * Bays are the report's counts per elevation. Pier 1's north roof carries the disused radar mast
 * the report mentions.
 */
export const PIER_SHEDS = Object.freeze([
  {
    id: 'pier-1', building: 317, built: 1934,
    nw: [-3427.86, -1437.49], ne: [-3410.94, -1440.46], se: [-3390.52, -1311.85], sw: [-3407.67, -1309.13],
    apron: [3, 9, 6.5], eave: 9.2, ridge: 11.6, monitor: 13.4, monitorWidth: 3.2,
    monitorRuns: [[0.06, 0.32], [0.38, 0.64], [0.7, 0.95]],
    bays: { side: 23, south: 3, north: 3 }, southStories: 2, sideDoors: 'alternate', westDoors: false,
    radar: true, southMax: 7, replaces: ['201006.0001021'],
  },
  {
    id: 'pier-2', building: 319, built: 1911, name: 'Herbst Pavilion and Cowell Theater',
    nw: [-3346.78, -1496.38], ne: [-3319.63, -1500.75], se: [-3292.06, -1327.09], sw: [-3319.44, -1322.58],
    apron: [1.5, 9, 6], eave: 10.6, ridge: 13.9, monitor: 16.0, monitorWidth: 4.2,
    monitorRuns: [[0.03, 0.97]],
    bays: { side: 22, south: 5, north: 4 }, southStories: 2, sideDoors: 'every-second', westDoors: true,
    solar: true, replaces: ['201006.0000274'],
  },
  {
    id: 'pier-3', building: 321, built: 1935, name: 'Festival Pavilion',
    nw: [-3249.03, -1511.69], ne: [-3214.72, -1517.48], se: [-3186.72, -1343.62], sw: [-3221.16, -1338.47],
    apron: [2.5, 8.5, 6], eave: 10.4, ridge: 15.3, monitor: 17.6, monitorWidth: 4.6,
    monitorRuns: [[0.03, 0.97]], vents: 9,
    bays: { side: 32, south: 6, north: 6 }, southStories: 3, sideDoors: 'alternate', westDoors: true,
    replaces: ['201006.0000190', '201006.0000190-tower'],
  },
].map(Object.freeze));

/**
 * Storehouses: three storeys, hipped mission-tile roofs with a one-bay roof monitor, 12 bays on
 * the long sides and 3 on the ends, a concrete loading dock round the base. Grouped in pairs
 * with an elevated passage at the second and third storeys (`bridge`).
 */
export const STOREHOUSES = Object.freeze([
  { id: 'building-b', building: 310, letter: 'B', nw: [-3373.66, -1277.72], ne: [-3352.83, -1281.32], se: [-3342.24, -1217.99], sw: [-3363.44, -1214.28] },
  { id: 'building-c', building: 312, letter: 'C', nw: [-3343.34, -1282.46], ne: [-3322.51, -1286.07], se: [-3311.92, -1222.66], sw: [-3333.13, -1218.98] },
  { id: 'building-d', building: 314, letter: 'D', nw: [-3277.46, -1293.03], ne: [-3256.56, -1296.32], se: [-3246.55, -1233.26], sw: [-3267.45, -1229.84] },
  { id: 'building-e', building: 315, letter: 'E', nw: [-3247.32, -1297.6], ne: [-3226.4, -1301.04], se: [-3216.21, -1238.18], sw: [-3237.46, -1234.62] },
].map(Object.freeze));
export const STOREHOUSE_FORM = Object.freeze({ eave: 13.6, ridge: 18.4, monitorTop: 19.2, sill: [4.6, 9.2], dock: 1.1, dockWidth: 2.4 });
/** Elevated passages between each pair: the DataSF connector outlines. */
export const STOREHOUSE_BRIDGES = Object.freeze([
  { pair: ['building-b', 'building-c'], ring: [[-3338.84, -1254.48], [-3348.09, -1252.96], [-3347.75, -1250.91], [-3338.51, -1252.43]] },
  { pair: ['building-d', 'building-e'], ring: [[-3242.31, -1265.6], [-3251.43, -1264.02], [-3250.88, -1260.56], [-3241.77, -1262.15]] },
]);
export const STOREHOUSE_REPLACES = Object.freeze(['201006.0000714', '201006.0000716']);

/**
 * Building A: one storey, concrete gable roof with mission tile, rectangular, 19 bays on the long
 * sides. The roof steps down twice toward the north in three equal sections; a chimney rises
 * from the middle of the north end. The narrow lean-to north of it is the footprint's northern tail.
 */
export const BUILDING_A = Object.freeze({
  id: 'building-a', building: 308, built: 1934,
  nw: [-3402.47, -1272.16], ne: [-3386.9, -1274.01], se: [-3368.22, -1159.72], sw: [-3383.95, -1157.12],
  /** The lean-to that continues the west wall north toward Pier 1 (the footprint's northern tail). */
  tail: [[-3402.47, -1272.16], [-3398.22, -1272.4], [-3403.03, -1302.71], [-3407.29, -1302.13]],
  eave: 6.4, ridge: 9.6, step: 0.7, bays: 19,
  replaces: ['201006.0001208'],
});

// ---------------------------------------------------------------------------------------------
// The Marina grocery store at 15 Marina Boulevard (1959, Wurster, Bernardi & Emmons): a barrel
// roof whose arched end is the glazed front toward the lot and Marina Boulevard, stone-faced
// side walls, mosaic panels beside the east entrance. Its sign band is left empty (the game's
// storefront rule: no real names or marks).

/** Frame: origin the footprint's north-west corner, +s east along the front, +t north. */
export const GROCERY_FRAME = frame([-3490.96, -1012.85], [0.98679, -0.16186]);
export const GROCERY = Object.freeze({
  id: 'marina-grocery',
  address: '15 Marina Blvd',
  replaces: ['201006.0000431'],
  /** DataSF footprint (world). */
  footprint: [[-3438.02, -969.93], [-3402.71, -976.89], [-3410.91, -1025.98], [-3490.96, -1012.85], [-3484.78, -974.52], [-3461.02, -978.23], [-3459.84, -971.17], [-3481.8, -967.5], [-3482.93, -965.89], [-3482.46, -962.86]],
  /** The barrel-vaulted sales floor in frame coordinates: s across the front, t front to back. */
  vault: { s0: 0, s1: 81.1, t0: -38.8, t1: 0, eave: 5.9, crown: 9.3 },
  /** The flat-roofed back of house behind the vault. */
  backRoof: 5.2,
  canopy: { depth: 1.7, height: 3.5 },
  /** Front doors (s along the front) and the east door (t along the east wall). */
  frontDoors: [14, 67], eastDoor: -14,
});

/**
 * The parking lot, measured on the photo in GROCERY_FRAME. Rows are stall lines: from s0 to s1
 * at the stall's inner edge t (`side` +1: stalls extend toward +t; -1: toward -t), stall depth
 * and angle from the aisle. `gaps` are planter islands where the photo shows trees.
 */
export const GROCERY_LOT = Object.freeze({
  /** Paved area: behind the sidewalks of Marina Blvd, Laguna St, Buchanan St and North Point St. */
  paved: [[-18.7, -54], [112.3, -54], [112.3, 36.0], [-18.7, 36.0]],
  rows: [
    { id: 'north', axis: 's', at: 30.4, from: -16, to: 110, side: 1, depth: 5.4, angle: 60, gaps: [[47, 66.5]] },
    { id: 'centre-n', axis: 's', at: 17.4, from: -4, to: 95, side: 1, depth: 5.2, angle: 60, gaps: [[48.5, 64.5]] },
    { id: 'centre-s', axis: 's', at: 17.4, from: -4, to: 95, side: -1, depth: 5.2, angle: 60, gaps: [[48.5, 64.5]] },
    { id: 'front', axis: 's', at: 3.2, from: 8, to: 79.5, side: 1, depth: 5.2, angle: 60, gaps: [[52.5, 60.5]] },
    { id: 'west', axis: 't', at: -13.1, from: -44, to: 8, side: -1, depth: 5.4, angle: 60, gaps: [] },
    { id: 'east-1', axis: 't', at: 90.0, from: -46, to: 8, side: 1, depth: 5.4, angle: 60, gaps: [[-34, -28]] },
    { id: 'east-2', axis: 't', at: 102.6, from: -46, to: 8, side: -1, depth: 5.4, angle: 60, gaps: [] },
  ],
  /** Planted strips with trees, [s0, s1, t0, t1]: the line of trees down the east lot. */
  islands: [[95.6, 97, -46, 8]],
  stallWidth: 2.7,
  /** Driveways from the streets: [s, t] at the lot edge and the street's side. */
  driveways: [
    { at: [112.3, 26.5], toward: 'east', width: 7.5 },
    { at: [-18.7, 11], toward: 'west', width: 7 },
    { at: [24, 36.0], toward: 'north', width: 7.5 },
  ],
  /** Lot light poles. */
  lights: [[-6, 24], [22, 24], [44, 24], [70, 24], [92, 26], [86, -20], [106, -12], [-10, -20]],
  /** Cart corrals. */
  corrals: [[30, 10.5], [74, 10.5], [95, -8]],
  /** Seeded share of stalls with a parked car (the photo's daytime count). */
  occupancy: 0.62,
});

// ---------------------------------------------------------------------------------------------
// George R. Moscone Recreation Center, 1800 Chestnut St: Tudor Revival clubhouse (cream stucco,
// dark half-timbering, grey shingle gables, brick chimney), the field house with its bleachers,
// four ball diamonds, tennis, pickleball and basketball courts, play areas and a dog play area.

/**
 * Frame of the clubhouse: origin the footprint's south-west corner on Chestnut St, +s east. The
 * gable ends face Chestnut St as in the photographs; DataSF's 9.9 m is the roof's typical height,
 * so the gym's ridge is set from the photographed pitch (about 26 degrees) instead.
 */
export const CLUBHOUSE_FRAME = frame([-3474.14, -648.27], [27.53, -4.7]);
export const CLUBHOUSE = Object.freeze({
  id: 'moscone-clubhouse',
  replaces: ['201006.0003101'],
  footprint: [[-3474.17, -674.87], [-3474.03, -673.91], [-3484.87, -672.33], [-3483.57, -663.35], [-3484.59, -663.21], [-3483.09, -651.24], [-3479.78, -651.67], [-3479.45, -648.95], [-3474.36, -649.62], [-3474.14, -648.27], [-3446.61, -652.97], [-3446.59, -654.24], [-3444.13, -657.48], [-3445.02, -663.16], [-3446.99, -664.74], [-3448.64, -675.99], [-3449.82, -675.78], [-3450.14, -678.05]],
  wall: 4.3,
  /** Gabled blocks in frame coordinates: [s0, s1, t0, t1], ridge along 's' or 't', eave, ridge. */
  blocks: [
    { id: 'gym', rect: [0.4, 27.4, 0.4, 20.4], ridgeAlong: 't', eave: 6.0, ridge: 12.6 },
    { id: 'west-wing', rect: [-8.3, 0.4, 1.4, 20.4], ridgeAlong: 't', eave: 4.3, ridge: 8.6 },
    { id: 'north-wing', rect: [-8.3, 28.4, 20.4, 25.6], ridgeAlong: 's', eave: 4.3, ridge: 7.0 },
  ],
  chimney: { s: -3.2, t: 9.5, size: 1.3, top: 10.9 },
  entrance: { s: -4.2, t: 1.4 },
});

export const FIELDHOUSE = Object.freeze({
  id: 'moscone-fieldhouse',
  replaces: ['201006.0008170'],
  footprint: [[-3532.67, -810.36], [-3533.02, -813.64], [-3540.46, -812.17], [-3550.78, -798.15], [-3549.68, -791.15], [-3546.1, -791.74], [-3544.1, -779.54], [-3536.61, -780.82], [-3538.92, -795.33], [-3533.59, -802.52], [-3517.18, -805.23], [-3517.4, -807.04], [-3519.45, -806.78], [-3520.21, -812.13]],
  height: 3.1,
  /** The bleachers face this point (the Hennessey diamond). */
  faces: [-3505, -772],
});

/**
 * Ball diamonds, measured on the photo: the skinned infield circle (centre, radius) and home
 * plate. Bases are 60 ft (18.29 m) apart for the youth and softball diamonds here; the pitching
 * plate is 46 ft (14.0 m) from home. `field` names the survey area.
 */
export const DIAMONDS = Object.freeze([
  { field: 'Baseball 4 Hennessey', centre: [-3511.2, -780.2], radius: 23, home: [-3525.6, -794.2] },
  { field: 'Baseball 2 Garrigan', centre: [-3407.3, -799.3], radius: 22, home: [-3401.4, -816.2] },
  { field: 'Softball 3', centre: [-3494.5, -704.3], radius: 17.2, home: [-3505.6, -694.2] },
  { field: 'Baseball 1', centre: [-3387.5, -707.7], radius: 18.2, home: [-3390.2, -691.8] },
].map(Object.freeze));
export const BASE_PATH_M = 18.29;
export const PITCH_M = 14.0;

// ---------------------------------------------------------------------------------------------
// Marina Green: the outdoor fitness court in the east triangle (the blue court in the photo and
// the survey's 1,706 sq ft Fitness Area), its neighbouring parallel bars, the older concrete
// fitness pad and the numbered par-course stations.

export const FITNESS_COURT = Object.freeze({
  id: 'marina-fitness-court',
  /** Survey corners, clockwise from the east corner. */
  corners: [[-3639, -1181.65], [-3646.65, -1172.45], [-3657.05, -1180.55], [-3649.3, -1189.85]],
  /** The court's feature wall stands on this edge (the photo's south-west side). */
  wallEdge: 3,
  /** Metres the drawn court moves off its survey place, away from the street: the game's Marina Boulevard is
   *  wider than the real one, so the bike path beside it runs over the court's street side. */
  offPath: 3.2,
});

// ---------------------------------------------------------------------------------------------
// Marina small craft harbors: what the harbor module (../harbor) does not draw. The Gashouse
// Cove wave wall from the survey's "E Seawall", and survey gangways the harbor plan lacks.

/** Centre line of the East Harbor sea wall and wave fence, from the survey outline. */
export const EAST_WALL = Object.freeze({
  id: 'gashouse-cove-wall',
  legs: [
    // The survey's short leg south from [-3714.7, -1356.75] along the Marina Green shore is left to
    // the land-edge sea wall; this starts where the wall leaves the shore.
    { kind: 'wall', points: [[-3714.7, -1356.75], [-3543.3, -1384.05], [-3535.2, -1380.95]] },
    { kind: 'fence', points: [[-3532.8, -1379.8], [-3518.5, -1410.45], [-3454.5, -1382.1]] },
  ],
  wallTop: 2.5, fenceTop: 2.1,
});

/** Distance under which a survey gangway counts as one the harbor already draws (metres). */
export const GANGWAY_MATCH_M = 7;
