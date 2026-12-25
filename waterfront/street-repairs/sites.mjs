// Street repairs handed over by the building-front survey (asset-owner-repairs.md, 2026-11-29/30).
// Ground work only: paint, kerb paint, flush rails, delineators, hedges and planting. No building is changed.
//
// References (all for comparison only; nothing is shipped):
//  - Mapillary street photographs registered by the survey (2021-08-10, 2022-06-08, 2023-05, 2025-08-17,
//    2025-08-20), the frames in pass-1/batches/00x-*/reference and the matched game cameras beside them.
//  - SFMTA, "The Embarcadero Enhancement Project" quick-build (2022-2023): green curbside bike lane on the
//    northbound (waterfront) side with white delineator posts at block entries, green bike pocket between the
//    through lanes and the right-turn lane on the southbound approach to Mission Street.
//  - SFMTA crosswalk standard: continental ("ladder") bars 24 in (0.61 m) wide on 48 in (1.22 m) centres,
//    parallel to traffic, 10 ft (3.05 m) crossing width or wider.
//  - City and County of San Francisco 2025 8 cm orthophoto, read through the survey's registered cameras.
//  - Belt Railroad remnants: flush, disused rails in the Jefferson Street ramp west of Hyde (2017 and 2021
//    photographs) and in the landward Embarcadero lane between North Point and Beach (2025-08-20 photograph).

/** NB Embarcadero carriageways, Mission Street to North Point, in travel order. */
export const NB_EMBARCADERO = Object.freeze(['c12553201', 'c12554201', 'c12555202', 'c12556202', 'c12557201', 'c12559201', 'c12560201']);

export const BIKE_LANE = Object.freeze({
  /** Paint keeps off the gutter seam by this much. */
  gutter: 0.15,
  /** Kerb-side white edge line, green width and the white line on its traffic side (Pier 5 frame). */
  edge: 0.1, green: 1.6, line: 0.15,
  /** Hatched buffer on the traffic side (two white lines, diagonal bars), the delineators stand in it. */
  buffer: 0.6, outer: 0.12, hatchEvery: 3, hatchWidth: 0.12,
  /** Bike stencils: the first this far into a block, then every `every` metres. */
  firstStencil: 7, every: 70, minBlock: 18,
  /** White flexible delineators in the buffer: the first at 3.5 m into a block, then every `postEvery` metres. */
  posts: Object.freeze([3.5]), postEvery: 9,
  /** Paint height above roadGround: under the game's lane lines (markings.js, +0.276). */
  liftGreen: 0.271, liftWhite: 0.274, liftGlyph: 0.275,
  /** Stop the green this far before the north end of the route (the one-lane Pier 39 stretch has none). */
  northLimitX: -1196,
});

/**
 * The southbound green bike lane by the plaza in front of the Ferry Building, at the curb on the city side
 * (photograph of August 4, 2026: "The Embarcadero (San Francisco)", Wikimedia Commons, CC BY 3.0 PL). It
 * starts past the Washington Street crosswalk, breaks at the plaza crossing and moves off the curb into the
 * green pocket at Don Chee Way. Stations are meters along the edge.
 */
export const SB_BIKE_LANE = Object.freeze({ edge: 'c12553103', from: 27, merge: 318, crossing: Object.freeze({ at: Object.freeze([-61.5, 59.8]), clear: 6.5 }), step: 2 });

/** Southbound approach to Mission Street from Don Chee Way (2025-08-17 photograph). */
export const DON_CHEE_POCKET = Object.freeze({
  edge: 'c12553102',
  /** Stations along the edge (it is 87 m long; the Mission crosswalk takes the last ~9 m). */
  from: 26, to: 76.5,
  /** Lateral offsets right of the centreline (the curb is at +7.35): green 1.85 m, a white line each side. */
  green: Object.freeze([2.05, 3.9]), line: 0.12,
  /** Arrows: through arrow in the lane left of the pocket, right-turn arrow in the curb lane. */
  arrows: Object.freeze([{ s: 58, lateral: -0.15, kind: 'through' }, { s: 58, lateral: 5.65, kind: 'right' }]),
  stencil: Object.freeze({ s: 44, lateral: 2.98 }),
});

/**
 * Pier 35 passenger entry at Bay Street: continental crosswalk across the northbound carriageway. The
 * survey's registered camera stands on the crossing ((-1084.68, -1261.67), looking across to the terminal).
 */
export const PIER35_CROSSWALK = Object.freeze({
  edge: 'c12560201', at: Object.freeze([-1084.68, -1261.67]),
  /** Bars: 0.61 m wide on 1.22 m centres across the road, 3.66 m long (12 ft crossing). */
  bar: 0.61, pitch: 1.22, length: 3.66,
});

/** Flush, disused Belt Railroad rails (standard gauge) embedded in the asphalt. */
export const RAILS = Object.freeze({
  gauge: 1.435, head: 0.075, groove: 0.045,
  /** Each rail sits in a concrete strip with a patched asphalt seam outside it (2025-08-20 photograph). */
  strip: 0.4, seam: 0.22,
  runs: Object.freeze([
    // Jefferson Street ramp west of Hyde, beside the rowing clubs (2021-08-10 photograph): the track keeps
    // right (north) of the crown, the length of the straight ramp.
    Object.freeze({ id: 'aquatic-park-ramp', edge: 'c7460000', from: 4, to: 92, lateral: 1.2 }),
    // The Embarcadero between North Point and Beach, landward lane beside the concrete arcade (2025-08-20).
    Object.freeze({ id: 'embarcadero-north-point-beach', edge: 'c12561101', from: 12, to: 160, lateral: 0.6 }),
  ]),
  lift: 0.273,
});

/**
 * The hedge behind the landward sidewalk opposite Pier 5 (2022-06-08 photograph, west-facing): a clipped
 * evergreen hedge from Washington Street to Broadway, with the Golden Gateway trees behind. In the
 * photograph its top stands about 1.8 times the height of the parked pickup and SUV (about 2.6 m over
 * the sidewalk), and its sunlit face is a bright mid green, lighter than the boxwood kit's leaf.
 */
export const PIER5_HEDGE = Object.freeze({
  edge: 'c12554101',
  /** Stations along the southbound carriageway, Broadway (start) to Washington (end); 258 m long. */
  from: 14, to: 246,
  /** Hedge line: this far landward of the kerb line (sidewalk 2.35 m, then the planting bed). */
  setback: 3.05, spacing: 1.45,
  /** The kit's 1 m boxwood piece scaled to the photograph: 1.55 m a piece, 2.6 m high, 1.4 m deep, on the 0.3 m bed. */
  scale: Object.freeze([1.55, 2.6, 1.4]), lift: 0.3,
  /** Leaf colour multiplier for this hedge's own material (the kit's leaf alone reads dark from the far kerb). */
  tint: Object.freeze([4.0, 3.2, 3.2]),
  /** Junction mouths (no hedge): within this distance of another street's centreline. */
  junctionClear: 9,
});

/**
 * The trees behind that hedge, seen over it in the same photograph: [id, x, z, form (2 = spreading), height, width].
 * Our own spacing (about 35 ft), clear of the walls; world.mjs adds them to the street tree table.
 */
export const PIER5_TREES = [
  [6105501, -362.19, -386.20, 2, 8.4, 5.7],
  [6105502, -338.04, -350.47, 2, 9.9, 7.2],
  [6105503, -331.87, -343.28, 2, 10.8, 7.6],
  [6105504, -325.53, -334.37, 2, 9.8, 6.6],
  [6105505, -319.53, -326.30, 2, 11.2, 7.5],
  [6105506, -313.34, -317.13, 2, 10.1, 7.5],
  [6105507, -308.29, -308.66, 2, 8.8, 6.1],
  [6105508, -301.94, -301.66, 2, 10.1, 7.4],
  [6105509, -296.89, -294.17, 2, 9.9, 7.3],
  [6105510, -292.53, -285.78, 2, 9.9, 6.6],
  [6105511, -285.04, -277.17, 2, 8.5, 6.3],
  [6105512, -278.58, -267.70, 2, 8.4, 5.5],
  [6105513, -272.65, -258.72, 2, 10.7, 8.0],
  [6105514, -266.99, -249.63, 2, 8.1, 5.8],
  [6105515, -260.21, -239.78, 2, 10.2, 7.4],
  [6105516, -253.26, -231.52, 2, 9.2, 6.9],
  [6105517, -247.01, -222.12, 2, 10.7, 7.9],
  [6105518, -241.76, -213.70, 2, 10.1, 6.9],
  [6105519, -236.78, -206.16, 2, 9.5, 7.1],
];

/**
 * Road wear on the same streets (street-repairs-2): asphalt patches, manholes, drain grates at the kerb, a faint
 * oil line in each lane, faded old paint at two crossings, red kerbs at corners and hydrants, a stop line at Pier 35.
 */
export const ROAD_WEAR = Object.freeze({
  edges: Object.freeze([...NB_EMBARCADERO, 'c12553102', 'c12554101', 'c12561101', 'c7455000', 'c7456000', 'c7457000']),
  /** Lane width for oil lines; one oil line per lane, 0.9 m wide. */
  lane: 3.3, oilWidth: 0.9,
  /** Mean spacing along each edge (metres) of patches, manholes and drain grates. */
  patchEvery: 14, manholeEvery: 55, drainEvery: 48,
  /** Red kerb: this long at each block corner, and one 6 m hydrant zone mid-block. */
  redCorner: 7.5, redHydrant: 6,
  /** Stop line 1.2 m before the Pier 35 crosswalk, 0.45 m wide (SFMTA 18 in). */
  stopGap: 1.2, stopWidth: 0.45,
  /** Faded old crosswalk bars: Pier 35 (shifted half a bar) and the east end of Jefferson at Powell. */
  ghost: Object.freeze([Object.freeze({ edge: 'c12560201', at: Object.freeze([-1084.68, -1261.67]), shift: 0.61, along: 0.9 }),
    Object.freeze({ edge: 'c7455000', station: 4.5, shift: 0.5, along: 0 })]),
});

/**
 * Jefferson Street, Powell to Jones (2022-06-12 photograph and the city's Jefferson Street Improvement
 * Project): granite-sett parking and loading strips along both kerbs, a pale concrete band where they meet the
 * travel lanes, and a pale gutter band at the kerb. The travel lanes stay asphalt.
 */
export const JEFFERSON_SETTS = Object.freeze({
  edges: Object.freeze(['c7455000', 'c7456000', 'c7457000']),
  /** Keep clear of the crosswalks at each end. */
  endClear: 9.5,
  /** Lateral bands measured in from the kerb line: gutter 0.30 pale, setts to 2.70, pale band to 3.15. */
  gutter: 0.3, setts: 2.7, band: 3.15,
  lift: 0.271, liftBand: 0.273,
});

/** Castro and 18th Streets, node n25813000: the four crosswalks lie 6.35 to 9.35 m from it (street-markings.json). */
export const CASTRO_RAINBOW = Object.freeze({
  at: Object.freeze([-3637.59, 3841.57]), edges: Object.freeze(['c891000', 'c3791000', 'c892000', 'c3790000']),
  from: 6.3, to: 9.4, gutter: 0.35, repeats: 3, lift: 0.285, colors: Object.freeze(['rainbowRed', 'orange', 'yellow', 'rainbowGreen', 'blue', 'violet']),
});
