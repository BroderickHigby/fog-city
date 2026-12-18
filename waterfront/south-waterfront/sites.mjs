// The south waterfront, Ferry Building to South Beach Harbor: every placed site as plain data.
// No three.js, DOM, clock or network. README.md gives the method and the sources.
//
// Coordinates: Fog City metres (src/geo/project.ts: origin the Ferry Building clock tower, +x
// east, +z south). Headings are compass bearings in degrees. Lines run south (or out from the
// shore) so the bay lies on the left of travel.
//
// Sources (all read on VERIFIED):
//  - DataSF building footprints as shipped in public/tiles/sf (sf16_bldgid ids below).
//  - USDA NAIP natural-colour orthophoto (public domain), USGS The National Map ImageServer
//    USGSNAIPImagery, requested in the game's projection (PHOTO). Traced by hand on labelled
//    crops and, for the seawall, by the edge tracer documented in README.md.
//  - Port of San Francisco and BCDC documents for names, years and styles (SOURCES).
export const PIER_SEVEN = Object.freeze({id:'201006.0000855',deckY:3.06});

// The LiDAR package merges the Pier 1, 1½ and 3 bulkheads and reconstructs the
// three-dimensional pediments at Piers 3 and 5 as separate rooftop boxes.
export const CENTRAL_BULKHEADS = ['201006.0000524', '201006.0003757'];
export const CENTRAL_ROOF_BOXES = CENTRAL_BULKHEADS.map(id => id + '-tower');

export const VERIFIED = '2026-11-26';

export const SOURCES = Object.freeze({
  naip: 'https://imagery.nationalmap.gov/arcgis/rest/services/USGSNAIPImagery/ImageServer',
  ferryTerminal: 'https://www.sfport.com/about/news/expanded-downtown-ferry-terminal-opens',
  southBasin: 'https://www.federalregister.gov/documents/2016/07/06/2016-15875/takes-of-marine-mammals-incidental-to-specified-activities-taking-marine-mammals-incidental-to-the',
  bulkheadStyles: 'https://www.bcdc.ca.gov/wp-content/uploads/sites/354/2024/05/SFWSAP_ADA.pdf',
  pier28: 'https://noehill.com/sf/landmarks/poi_pier_28.asp',
  historicDistrict: 'https://ohp.parks.ca.gov/ListedResources/Detail/N2325',
  ferryBuildingPhoto: 'https://www.loc.gov/item/2013630363/',
});

/** The orthophoto crops the traces were read from. Not shipped. */
export const PHOTO = Object.freeze({
  source: 'USDA FSA NAIP natural colour, USGS USGSNAIPImagery ImageServer exportImage, public domain (US Government work)',
  crops: Object.freeze([
    Object.freeze({ bounds: Object.freeze([-150, -150, 950, 950]), metres: 0.6, sha256: '2e08747e4eec8dbd1eb3ac61eca0212a32ab2e6468e596be494f6d6679b8e86a' }),
    Object.freeze({ bounds: Object.freeze([150, 850, 950, 2050]), metres: 0.6, sha256: '2d5301e8e0d0c931f06e61dd7315519eb21359c746234369fdd7c89b8b44065c' }),
    Object.freeze({ bounds: Object.freeze([500, 1540, 840, 1960]), metres: 0.3, sha256: '298c8f53aed3171d9460d71b7c0d244430f4106d498d82e5b2a4cbc0bb734757' }),
  ]),
});

const pts = (a) => Object.freeze(a.map((p) => Object.freeze(p)));

// Pier 1 and the Gate B landing follow the National Map orthophoto in the same metre grid.
// The NPS Central Embarcadero Piers nomination identifies the long Pier 1 transit shed.
// SF BCDC's Ferry Building site plan identifies Gate B off the north promenade.
export const PIER_ONE = Object.freeze({
  building: '201006.0000146', deckY: 3.46,
  polygon: pts([
    [-133.4,-183.6], [-123.4,-184], [44.6,-307.2], [49.8,-307.2], [71.8,-278], [72.2,-274.4],
    [25.8,-238.8], [-13.8,-199.6], [-63,-163.2], [-56.6,-154.4], [-87.8,-131.2],
    [-83.8,-126.4], [-97,-118], [-131.4,-165.2], [-136.2,-180.4],
  ]),
  landEdges: Object.freeze([[12,13],[13,14],[14,0]]),
});

/**
 * Open seawall runs: the promenade edge where it meets the bay, south-going. Each run gets a
 * deck strip over the game's coarse shore, a seawall face, a railing and lamps.
 * `traced`: points from the edge tracer; `hand`: points read by hand from the photo.
 */
export const SEAWALL = Object.freeze([
  Object.freeze({
    id: 'rincon',
    name: 'Herb Caen Way, Pier 14 to Rincon Park',
    method: 'traced',
    accuracyM: 1,
    line: pts([[185.7, 242.1], [210, 269.9], [232.2, 292.3], [254, 316.3], [265.9, 327.9], [282.1, 345.8], [295.3, 360.2], [310.9, 376.5], [319.3, 385.2], [328.1, 393.6], [333.9, 400.5], [367, 434.8], [392.3, 463], [403.1, 479.4], [410.6, 496.3], [414.1, 507.1], [420.8, 519.1], [424.9, 525.4]]),
  }),
  Object.freeze({
    id: 'brannan',
    name: 'Pier 30-32 south edge and Brannan Street Wharf',
    method: 'traced',
    accuracyM: 1.5,
    line: pts([[568, 1105.1], [557.6, 1107.4], [550.5, 1108.9], [544.9, 1116.8], [536.8, 1136.2], [537, 1145.9], [539.3, 1179.2], [540.1, 1192.8], [542.5, 1216], [547.2, 1278.2], [549.3, 1289], [550.4, 1302.8], [552.8, 1317.7], [555, 1344]]),
  }),
  Object.freeze({
    id: 'south-beach',
    name: 'South Beach Harbor promenade',
    method: 'hand',
    accuracyM: 1.5,
    line: pts([[528.5, 1562], [532.2, 1625], [535.9, 1690], [539.5, 1750], [544.2, 1832]]),
  }),
]);

/**
 * The Ferry Building's bay side and the ferry terminal. `deck`: the pile-supported deck from the
 * building's bay wall (8 m apron) round the Ferry Plaza, the 2020 Embarcadero Plaza over the old
 * south lagoon and the East Bayside Promenade along Gates E, F and G (the outline is read off the
 * photo; the inner edge is the DataSF footprint as placed by content/landmarks.json).
 */
export const FERRY = Object.freeze({
  building: '201006.0000058',
  apronM: 8,
  decks: Object.freeze([
    Object.freeze({
      id: 'ferry-bayside',
      name: 'Bayside apron and Ferry Plaza',
      polygon: pts([[-15.39, -101.8], [-8.93, -106.52], [60.7, -11.3], [182.9, -79.3], [217.9, -32.9], [120.0, 65.7], [104.22, 61.72]]),
      landEdges: Object.freeze([[5, 6], [6, 0]]),
    }),
    Object.freeze({
      id: 'ferry-south-basin',
      name: 'Embarcadero Plaza and East Bayside Promenade (Gates E, F, G)',
      polygon: pts([
        [104.22, 61.72], [120.0, 65.7], [134.5, 86.5], [156.7, 116.8], [166.4, 109.7], [173.7, 119.8], [164.05, 126.85],
        [186.5, 157.5], [194.6, 151.6], [201.7, 161.3], [193.6, 167.2], [196.0, 172.0], [194.5, 177.5], [190.0, 179.0],
        [185.5, 177.5], [173.57, 155.92], [135.4, 115.2], [115.7, 129.6],
        // The USDA NAIP aerial shows continuous hardscape from the Agriculture Building
        // (DataSF 201006.0001038) to the Ferry Building. Bridge the coarse shoreline cutout.
        [117.24, 132.29], [103.28, 142.51], [97.49, 146.75], [87.99, 135.30],
        [70.59, 118.29], [66.19, 107.88], [61.25, 93.18], [65.71, 89.92],
      ]),
      landEdges: Object.freeze([
        [0, 1], [15, 16], [16, 17], [17, 18], [18, 19], [19, 20],
        [20, 21], [21, 22], [22, 23], [23, 24], [24, 25], [25, 0],
      ]),
    }),
    Object.freeze({
      id: 'gate-b-landing', name: 'North promenade at Gate B', kind: 'landing',
      polygon: pts([[-61.4,-80.4],[-13.4,-116],[-7.4,-118],[-2.2,-112.4],[-5,-108.8],[-8.93,-106.52],[-15.39,-101.8],[-54.49,-72.6]]),
      landEdges: Object.freeze([[5,6],[6,7],[7,0]]),
    }),
  ]),
  /** WETA's outdoor amphitheater, centered near the organizer's pin for Echoes. Tier sizes are visual estimates. */
  plaza: Object.freeze({ x:110.98, z:103.22, yaw:-.93, name:'WETA Plaza',
    plan:'https://www.sfport.com/media/9504/download', photo:'https://www.bigartloop.org/echoes-a-voice-from-uncharted-waters' }),
  /**
   * Ferry gates: a gangway from the deck edge to a float. Floats: centre, bearing of the long
   * axis, length, width. canopy: a shelter over the float.
   */
  gates: Object.freeze([
    Object.freeze({ id: 'gate-b', name: 'Gate B', gangway: pts([[-4.8,-115.5],[19.8,-133.4]]), float: Object.freeze({ x: 35.2, z: -143.8, bearing: 54, length: 41, width: 9.0 }), canopy: true }),
    Object.freeze({ id: 'north-1', name: 'north basin berth', gangway: pts([[97.1, -31.4], [90.0, -46.0]]), float: Object.freeze({ x: 96.2, z: -59.8, bearing: 37, length: 32, width: 5 }), canopy: false }),
    Object.freeze({ id: 'north-2', name: 'north basin berth', gangway: pts([[151.4, -60.0], [147.0, -77.0]]), float: Object.freeze({ x: 156.4, z: -86.6, bearing: 65, length: 34, width: 5 }), canopy: false }),
    Object.freeze({ id: 'gate-e', name: 'Gate E', gangway: pts([[131.5, 82.0], [160.5, 61.5]]), float: Object.freeze({ x: 175.3, z: 50.4, bearing: 53.8, length: 34, width: 7 }), canopy: true, building: '201006.0008789' }),
    Object.freeze({ id: 'gate-f', name: 'Gate F', gangway: pts([[170.05, 114.75], [198.3, 98.0]]), float: Object.freeze({ x: 217.6, z: 83.6, bearing: 60.2, length: 44, width: 8 }), canopy: true }),
    Object.freeze({ id: 'gate-g', name: 'Gate G', gangway: pts([[198.15, 156.45], [228.0, 137.0]]), float: Object.freeze({ x: 247.0, z: 124.0, bearing: 59.7, length: 44, width: 8.4 }), canopy: true }),
  ]),
  /**
   * Flagpoles on the roof behind the street front (Library of Congress photo, LC-DIG-highsm-20935),
   * in the landmark model's frame (glTF: +x the north-west end, -z the street front, metres).
   */
  flags: pts([[-16, 20.6, -5.2], [16, 20.6, -5.2], [-46, 14.75, 4.0], [46, 14.75, 4.0], [-86, 14.75, 4.0], [86, 14.75, 4.0]]),
});

/** Pier 14: the 638 ft public walkway out from the seawall, round viewing end. */
export const PIER14 = Object.freeze({
  root: Object.freeze([192.3, 226.2]),
  end: Object.freeze([349.2, 110.8]),
  widthM: 5.5,
  endRadiusM: 5.6,
  accuracyM: 1.5,
});

/**
 * Historic piers. front: the DataSF footprint edge on the Embarcadero, a polyline running with the
 * street on its left (Pier 38's wall has a shallow bend);
 * sides: the long shed walls on the slips (a to b, the slip on the left). style: 'mission' (Piers 26 and 28, 1912-1913) or
 * 'mediterranean' (Pier 38); null = a plain shed front (Pier 40).
 */
export const PIERS = Object.freeze([
  Object.freeze({
    id: 'pier-26', label: 'PIER 26', building: '201006.0000040', built: '1912-1913', style: 'mission',
    front: pts([[531.06, 751.84], [519.83, 704.03]]),
    sides: Object.freeze([pts([[750.32, 684.39], [531.06, 751.84]]), pts([[551.83, 693.15], [735.84, 637.27]])]),
  }),
  Object.freeze({
    id: 'pier-28', label: 'PIER 28', building: '201006.0000149', built: '1912-1913', style: 'mission',
    front: pts([[552.13, 855.14], [544.8, 819.14]]),
    sides: Object.freeze([pts([[749.55, 813], [556.69, 853.22]]), pts([[580.92, 812.55], [742.49, 779.58]])]),
  }),
  Object.freeze({
    id: 'pier-38', label: 'PIER 38', building: '201006.0000054', built: '1908-1909 (bulkhead later)', style: 'mediterranean',
    // The footprint's street wall jogs by up to 0.6 m; the front stands clear of every jog.
    frontOffset: 0.65,
    front: pts([[509.49, 1509.97], [505.25, 1450.0], [506.0, 1430.0], [508.2, 1413.95]]),
    sides: Object.freeze([pts([[790.58, 1434.56], [518.67, 1455.63]]), pts([[521.02, 1421.59], [712.16, 1406.78]])]),
  }),
  Object.freeze({
    id: 'pier-40', label: 'PIER 40', building: '201006.0000373', built: '1908-1909', style: null, apron: false,
    front: null,
    sides: Object.freeze([pts([[717.4, 1541.19], [589.29, 1550.76]]), pts([[586.73, 1517.58], [714.77, 1508.07]])]),
  }),
]);

/** Pier decks the game draws as open water: the east half of Pier 30-32 and Pier 40 round its shed. */
export const PIER_DECKS = Object.freeze([
  Object.freeze({ id: 'pier-30-32', name: 'Pier 30-32', polygon: pts([[632, 903], [809, 898.8], [817.5, 1100], [632, 1107]]), landEdges: Object.freeze([[3, 0]]), level: Object.freeze([612, 1000]), accuracyM: 2 }),
  Object.freeze({ id: 'pier-40-deck', name: 'Pier 40', polygon: pts([[521, 1513.5], [760, 1496], [763, 1540], [524, 1557]]), landEdges: Object.freeze([[3, 0]]), level: Object.freeze([512, 1535]), accuracyM: 2 }),
]);

/** Landscaped greens against the seawall: raised turf beds (Rincon Park, Brannan Street Wharf). */
export const GREENS = Object.freeze([
  Object.freeze({ id: 'rincon-north-bed', name: 'Rincon Park north planting', polygon: pts([[273.25,351.25],[278.75,353.5],[286.0,360.25],[291.75,369.0],[295.5,377.0],[298.0,389.5],[301.25,408.0],[303.75,421.75],[305.75,431.25],[307.75,437.25],[303.5,434.5],[300.0,427.0],[296.75,417.25],[294.0,406.25],[289.25,394.75],[284.75,384.25],[280.25,374.25],[275.0,363.5]]) }),
  Object.freeze({ id: 'rincon-oval', name: 'Cupid’s Span lawn', polygon: pts([[305.75,382.0],[306.75,387.75],[311.25,394.0],[317.75,401.0],[324.0,405.25],[327.5,411.0],[334.0,414.25],[337.25,420.0],[343.25,422.25],[348.0,426.0],[351.75,431.5],[354.25,437.0],[356.25,444.25],[359.75,450.0],[364.5,454.25],[364.75,460.75],[363.75,466.25],[362.25,471.0],[356.25,470.25],[349.25,468.5],[341.5,465.0],[333.5,459.75],[325.75,453.0],[319.75,446.0],[314.75,438.0],[310.5,428.75],[307.25,418.25],[305.25,408.25],[304.5,397.75],[304.5,389.5]]) }),
  Object.freeze({ id: 'rincon-path-bed', name: 'Rincon Park path planting', polygon: pts([[311.25,438.5],[316.25,447.75],[324.25,457.5],[333.25,464.5],[343.5,470.5],[358.0,476.0],[354.5,479.75],[351.0,483.25],[344.0,480.25],[337.5,479.0],[328.0,476.0],[321.25,472.75],[316.5,470.25]]) }),
  Object.freeze({ id: 'rincon-round', name: 'Rincon Park restaurant lawn', polygon: pts([[362.25,487.0],[365.75,483.5],[372.0,480.5],[377.25,479.0],[382.75,479.25],[387.5,480.5],[391.75,483.25],[394.75,487.0],[397.25,492.75],[398.0,498.5],[397.5,505.5],[396.75,510.0],[395.25,508.5],[390.75,499.75],[380.75,505.25],[376.75,498.75],[368.0,504.5],[367.75,508.5],[362.25,511.75],[360.5,513.0],[357.5,506.5],[356.5,502.0],[356.75,497.0],[358.5,492.25]]) }),
  Object.freeze({ id: 'brannan-lawn', name: 'Brannan Street Wharf lawn', polygon: pts([[523.5,1212.75],[534.5,1212.75],[534.75,1231.25],[535.0,1248.0],[533.25,1255.25],[534.0,1257.0],[538.75,1257.25],[539.0,1290.25],[539.5,1316.0],[539.0,1321.75],[537.5,1325.75],[535.0,1328.75],[531.75,1330.25],[527.25,1331.0],[523.25,1330.5],[520.0,1329.0],[517.75,1326.5],[516.5,1322.75],[516.5,1317.0],[517.25,1302.0],[519.0,1284.0],[520.0,1264.25],[521.0,1245.75],[522.25,1228.25]]) }),
]);

/**
 * South Beach Harbor: main docks (west to east), the floating headwalk along the seawall, the
 * fixed south walkway and the rubble breakwater. Boats fill both sides of each main dock.
 */
export const HARBOR = Object.freeze({
  name: 'South Beach Harbor',
  docks: Object.freeze([
    pts([[536, 1613.6], [782, 1595]]),
    pts([[540, 1665], [780, 1649]]),
    pts([[542, 1715], [784, 1696]]),
    pts([[544, 1758.5], [786, 1743]]),
    pts([[550, 1799], [790, 1782]]),
    pts([[552, 1838], [785, 1824]]),
    pts([[554, 1874], [753, 1860]]),
  ]),
  headwalk: pts([[533.5, 1592], [549.5, 1900]]),
  walkway: pts([[550, 1903], [736, 1890]]),
  breakwater: pts([[815, 1565], [815, 1825], [750, 1922]]),
  slipPitchM: 4.6,
  occupancy: 0.86,
  sailShare: 0.72,
});

/**
 * Building records the drawn city should hide (not done here: see API.md). Each has the evidence.
 * kind 'phantom': a lidar tower under the Bay Bridge deck; 'stale': gone from the 2022 photo;
 * 'replaced': drawn by this module instead.
 */
export const SUPPRESS = Object.freeze([
  Object.freeze({ id: '201006.0009288', kind: 'replaced', note: 'Gate B gangway and covered float were exported as a solid waterfront office building.' }),
  Object.freeze({ id: '201006.0000874-tower', kind: 'phantom', note: 'Pier 24 Annex: a 70 m block from the lidar return of the Bay Bridge deck above a 10 m shed.' }),
  Object.freeze({ id: '201006.0000040-tower', kind: 'phantom', note: 'Pier 26: a 68 m block from the lidar return of the Bay Bridge deck above a 15 m shed.' }),
  Object.freeze({ id: '201006.0005521', kind: 'stale', note: 'A 9.5 m building standing in the south basin; the 2022 photo shows open water between Gates E and F (Pier 2 was removed for Gate F).' }),
  Object.freeze({ id: '201006.0008789', kind: 'replaced', note: 'Gate E gangway and float drawn as a 9.4 m solid box; this module draws the gangway, float and canopy.' }),
]);

/** Keep clear of other owners' work: the ballpark and the public-art placements. */
export const EXCLUDE = Object.freeze([
  Object.freeze({ id: 'ballpark', owner: 'waterfront/ballpark', kind: 'south-of', z: 1840, note: 'Oracle Park, the Portwalk and McCovey Cove.' }),
  Object.freeze({ id: 'cupids-span', owner: 'waterfront/sights/rincon.js', kind: 'circle', x: 324.1, z: 440.5, r: 20, note: "Cupid's Span in Rincon Park (photo position)." }),
  Object.freeze({ id: 'promenade-ribbon', owner: 'waterfront/public-art', kind: 'line-south-start', note: 'The Promenade Ribbon starts at the Ferry Building south end; this module stays on the bay side.' }),
]);

/** Route stops south from the Ferry Building (DataSF node ids on The Embarcadero), for the nav owner. */
export const SOUTH_STOPS = Object.freeze([
  Object.freeze(['n24550000', 'Ferry Building']),
  Object.freeze(['n24546000', 'Rincon Park']),
  Object.freeze(['n23604000', 'Pier 26']),
  Object.freeze(['n23597000', 'Brannan Street Wharf']),
  Object.freeze(['n23592000', 'South Beach Harbor']),
]);
