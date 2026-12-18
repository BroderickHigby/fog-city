// The F line block in front of the Ferry Building, measured against the game's own data.
//
// Every number here is either taken from a shipped data file (named beside it) or is a
// stated approximation. README.md explains each restriction and its evidence.
//
// Frame: metres, origin at the Ferry Building clock tower, +x east, +z south (src/geo/project.ts).
// "a" is the distance along the reference line: the DataSF centreline of the northbound
// Embarcadero carriageway (roads.json edge c12553201), from its south node n24550000 (Mission St)
// to its north node n24572000 (Washington St). The waterfront route starts on the same node, so
// a equals route metres to within 2 cm. "d" is the lateral offset, positive to the right of
// northbound travel (route.at convention), so the median is negative.

export const SPEC=Object.freeze({
  /** Standard gauge, as on every Muni rail line except the cable cars. */
  gauge:1.435,
  /** Distance between the two track centres: an approximation (11 ft 2 in), see README. */
  trackCentres:3.40,
  /** The trackway slab reaches just under the northbound median curb strip. */
  slabEast:-9.60,
  /** Rail top above the drawn ground: the asphalt ribbon is 0.20 above it (src/render/tile-geometry.ts ROAD_LIFT). */
  railLift:.209,
  /** The concrete trackway slab sits just under the rail heads. */
  slabLift:.205,
  /**
   * Proportions of Muni's own double-ended PCC cars ("Big Ten" class, St. Louis Car Co. 1948,
   * car 1006): 50 ft 5 in long, 9 ft 0 in wide, 10 ft 1 in high, 40,140 lb empty, St. Louis
   * B-3 trucks (Market Street Railway fleet page). Truck centres, wheelbase and floor height
   * are approximations for that body.
   */
  car:Object.freeze({
    length:15.37,
    width:2.74,
    /** Rail to roof crown (without poles). */
    height:3.07,
    truckCentres:7.30,
    wheelbase:1.93,
    wheelDiameter:.66,
    floor:.85,
    /** 18.2 t empty plus a light load, kg (the brief asks for 19 to 21 metric tons). */
    mass:20000,
  }),
});

export const LAYOUT=Object.freeze({
  /** Reference line: the northbound carriageway the cab drives (DataSF 3psu-pn9h). */
  edge:'c12553201',
  /**
   * Fillet radius used to round the reference polyline's 3.9 degree bend at a = 117. Small
   * enough that the fillet moves the tracks under 6 cm from the curb strip's polyline.
   */
  fillet:120,
  /**
   * Track centres. The northbound median curb strip ends 9.70 m left of the centreline
   * (half of the 14.7 m carriageway plus the 2.35 m strip, waterfront/curbs.mjs). The
   * northbound car body then clears the strip's face by 33 cm on the straight and by at
   * least 8 cm where its rear end swings out at the start of a crossover.
   */
  nb:-11.40,
  sb:-14.80,
  /**
   * Track ends (bumpers). South: 2.5 m clear of the Don Chee Way junction patch
   * (street-markings.json n54151000). North: 3 m before the northbound median curb strip
   * swings across the median into the Washington St node (route metre 393), and 7 m before
   * the cab's guide line leaves the carriageway for that node (route metre 397).
   */
  south:86,
  north:390,
  /** Each crossover is a cosine S-curve over this length (minimum radius 77 m). */
  crossoverLength:36,
  /** Crossover start (south end, on the northbound track); both slope from nb (south) to sb (north). */
  crossovers:Object.freeze({south:166,north:325}),
  /**
   * Stub terminals, car centre positions. Each car arrives over the crossover onto the
   * departure track, stops at the platform, changes ends and leaves the other way.
   * South: the northbound track beside the median curb strip, at the Ferry Building
   * (SFMTA stops s7283 and s4513, "The Embarcadero", a = 163 and 157).
   * North: the southbound track at the Washington St southbound stop (SFMTA s4534, a = 373).
   */
  terminals:Object.freeze({
    south:Object.freeze({a:150,stops:Object.freeze(['s7283','s4513']),name:'Ferry Building',platform:'curb'}),
    north:Object.freeze({a:372,stops:Object.freeze(['s4534']),name:'Washington St',platform:'island'}),
  }),
  /** The Washington St boarding island, west of the southbound track. */
  island:Object.freeze({a0:363,a1:383,inner:-16.25,outer:-18.75,height:.16}),
  /**
   * Overhead: bracket-arm poles west of the southbound track, outside every drivable lane.
   * Spaced about 30 m, moved where a street tree stands within 4.5 m (street-trees.json rows
   * at a = 116 to 160 and 247 to 300, d = -20 to -23). The pole at a = 368.5 stands on the
   * boarding island's back edge.
   */
  poles:Object.freeze({offset:-18.05,at:Object.freeze([94,129,155,185.5,216,251.5,277.6,307.5,338,368.5]),wire:5.6,arm:6.25}),
});

export const SERVICE=Object.freeze({
  /** About 25 mph: an approximation for a historic car in a reserved median. */
  lineSpeed:11.2,
  /** Through a crossover (trailing or facing), about 10 mph. */
  crossoverSpeed:4.5,
  accel:1.3,
  /** Service braking plan, and the most the controller may use (track brakes). */
  brake:1.2,
  emergency:3.0,
  /** Terminal dwell after the doors open, and door travel time, seconds. */
  dwell:17,
  doorTime:1.6,
  /** Opening state: both cars stand at their terminals with this much dwell left. */
  firstDeparture:5,
  /** Stand-off kept from anything ahead on the active rails. */
  standoff:2.0,
  /** A vehicle's predicted position counts this far ahead in time, seconds. */
  lookahead:Object.freeze([0,.8,1.6,2.4]),
});

export const SOURCES=Object.freeze([
  'Track route and direction: SFMTA Muni Simple Routes F-in / F-out via DataSF 9exe-acju (public/tiles/sf/muni.json), ODC PDDL 1.0.',
  'Stops: SFMTA Muni Stops via DataSF i28k-bkz6 (muni.json stops s7283, s4513, s4534), ODC PDDL 1.0.',
  'Median and carriageways: DataSF street centrelines 3psu-pn9h (roads.json), as drawn by the game (curbs.mjs, neighborhood-curbs.mjs, street-markings.json).',
  'Lateral check: USDA FSA NAIP orthophoto from the USGS National Map ImageServer USGSNAIPImagery, public domain (not shipped).',
  'Car proportions: Market Street Railway, Muni car 1006 specifications (streetcar.org), read 2026-11-26. The geometry is original.',
]);
