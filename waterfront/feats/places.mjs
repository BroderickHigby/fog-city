// The places the feats are judged at, as small fixed lists: a check is a few distances a frame, never a search of
// the road graph. Pure data. Every point here was read from the game's own roads and ground (public/tiles/sf,
// built as the game builds it: world.mjs prepareWorld) and places.spec-node.mjs holds it there.
//
// Game frame: metres, +x east, +z south, origin at the Ferry Building clock tower.

/**
 * The city's hilltops a car can reach: the highest point of road on each hill (the ground under the road, from the
 * game's own terrain; on Nob Hill the top of a through street, Jones St at Sacramento St, 3 m under an alley behind
 * it). `r` is the reach in metres; a hill counts once the car drives within it.
 * (Mount Davidson, Lone Mountain and Buena Vista have no road to the top, so they are not on the list.)
 */
export const HILLTOPS = Object.freeze([
  { id: 'twin-peaks', name: 'Twin Peaks', where: 'Christmas Tree Point Rd', x: -4691.6, z: 4504.1, r: 45 },
  { id: 'telegraph', name: 'Telegraph Hill', where: 'Telegraph Hill Blvd at Coit Tower', x: -1064.3, z: -800.9, r: 40 },
  { id: 'nob', name: 'Nob Hill', where: 'Jones St at Sacramento St', x: -1813.8, z: 350.4, r: 40 },
  { id: 'russian', name: 'Russian Hill', where: 'Vallejo St at Florence St', x: -1821.4, z: -263.8, r: 40 },
  { id: 'bernal', name: 'Bernal Heights', where: 'Bernal Heights Blvd', x: -1947.8, z: 5924.1, r: 45 },
  { id: 'potrero', name: 'Potrero Hill', where: '22nd St at Carolina St', x: -537.0, z: 4286.8, r: 40 },
  { id: 'olympus', name: 'Mount Olympus', where: 'Upper Ter', x: -4555.9, z: 3556.8, r: 40 },
  { id: 'alamo', name: 'Alamo Square', where: 'Hayes St at Pierce St', x: -3562.9, z: 2224.4, r: 40 },
].map((h) => Object.freeze(h)));

/**
 * Drives that count in one go: gates in order along the street, each passed within `r` m. `oneWay`: only from the
 * first gate to the last (down a hill); otherwise either way. `clean`: a scrape between the first and the last gate
 * ends the try. `gap`: the most sim ticks allowed from one gate to the next (60 a second) before the try ends.
 */
export const ROUTES = Object.freeze([
  // Filbert St, Hyde St to Leavenworth St (c5511000): the city's steepest block, about 31 %.
  { id: 'filbert', street: 'Filbert St', oneWay: true, clean: true, r: 11, gap: 1800, edges: ['c5511000'],
    gates: [[-2248.8, -514.3], [-2176.4, -525.8], [-2103.9, -537.3]] },
  // 22nd St, Vicksburg St to Church St (c1201000), as steep.
  { id: '22nd', street: '22nd St', oneWay: true, clean: true, r: 11, gap: 1800, edges: ['c1201000'],
    gates: [[-3095.8, 4513.8], [-3046.8, 4510.3], [-2997.7, 4506.7]] },
  // Lombard St's crooked block, Hyde St to Leavenworth St by Montclair Terrace (c8449000, c8448000; lombard/site.mjs).
  { id: 'lombard', street: 'Lombard St', oneWay: true, clean: true, r: 10, gap: 2400, edges: ['c8449000', 'c8448000'],
    gates: [[-2282.4, -720.9], [-2228.6, -734.6], [-2137.3, -743.8]] },
  // Hyde St, California St to the bay at Beach St: the cable car's hills.
  { id: 'hyde', street: 'Hyde St', oneWay: false, clean: false, r: 22, gap: 2700,
    gates: [[-2086.6, 502.4], [-2117.5, 309], [-2148.2, 115.5], [-2179.2, -77.9], [-2210.3, -271.3], [-2241.2, -464.8], [-2272.3, -658.2], [-2303, -851.7], [-2334.3, -1045.1], [-2365.7, -1238.4]] },
  // Market St, the Ferry Building to Castro St (5.1 km).
  { id: 'market', street: 'Market St', oneWay: false, clean: false, r: 26, gap: 3000,
    gates: [[-92.3, 113.2], [-271.7, 283.8], [-448.8, 459.6], [-627.8, 637.3], [-805.5, 814.1], [-982.5, 990.4], [-1161.9, 1168.6], [-1338.9, 1344.4], [-1509.6, 1527.1], [-1695.1, 1698.9], [-1874.1, 1877.2], [-2053.4, 2055.7], [-2233, 2234.4], [-2401.7, 2416.2], [-2578.6, 2591.5], [-2764.1, 2760.6], [-2944.5, 2937.9], [-3117.8, 3113.8], [-3289.4, 3293.6], [-3467.2, 3474], [-3654.1, 3643.8]] },
  // The Embarcadero, Fisherman's Wharf to the ballpark (4.1 km).
  { id: 'embarcadero', street: 'The Embarcadero', oneWay: false, clean: false, r: 30, gap: 3000,
    gates: [[-1657.9, -1456.8], [-1410.2, -1404.9], [-1178, -1316.4], [-963, -1183.2], [-795.3, -1000.1], [-622.2, -821], [-476, -613.5], [-350.3, -409.8], [-213.4, -199.4], [-49, -17.4], [104.3, 184.3], [263.6, 364.9], [391, 568.8], [491.5, 788.4], [523.7, 1030.2], [479.8, 1268.9], [475.1, 1520.8]] },
  // The Great Highway along Ocean Beach, Point Lobos Ave to Skyline Blvd (5.9 km).
  { id: 'great-hwy', street: 'Great Hwy', oneWay: false, clean: false, r: 30, gap: 3600,
    gates: [[-10413.9, 2080.4], [-10354.6, 2363], [-10332.4, 2653.8], [-10300.8, 2941.4], [-10263.5, 3234.1], [-10264, 3526.9], [-10236.3, 3821.1], [-10206.1, 4115], [-10175.9, 4408.9], [-10145.6, 4702.8], [-10115.2, 4996.7], [-10084.9, 5290.5], [-10054.5, 5584.4], [-10024.2, 5878.3], [-9993.9, 6172.2], [-9963.5, 6466.1], [-9957.8, 6759], [-9974.8, 7052], [-9942.1, 7345.3], [-9868.5, 7626.1], [-9630.3, 7796.2]] },
].map((r) => Object.freeze({ ...r, gates: Object.freeze(r.gates.map((g) => Object.freeze(g))), edges: Object.freeze(r.edges ?? []) })));

/**
 * Sights at a time of day (the weather the player picked: V, or Weather in the menu). `weathers`: the presets
 * that count (art/presets.js WEATHER_CHOICES).
 */
export const SIGHTS = Object.freeze([
  // Coit Tower's parking loop on Telegraph Hill Blvd (c12479001, c12479002; coit-park/plaza.js).
  { id: 'coit', name: 'Coit Tower', x: -1064.3, z: -800.9, r: 60, weathers: Object.freeze(['night']) },
  // The south end of the Golden Gate Bridge: the deck of Hwy 101 past the toll plaza (c19205000, c19256000).
  { id: 'gg-south', name: 'the Golden Gate Bridge', x: -7372, z: -1660, r: 60, weathers: Object.freeze(['golden', 'dusk', 'blue-hour']) },
  // The top of Twin Peaks, above the marine layer.
  { id: 'peaks-fog', name: 'Twin Peaks', x: -4691.6, z: 4504.1, r: 60, weathers: Object.freeze(['fog']) },
].map((s) => Object.freeze(s)));

/** The seven weathers of the game (art/presets.js WEATHER_CHOICES), for "a fare in every weather". */
export const WEATHERS = Object.freeze(['morning', 'clear', 'golden', 'dusk', 'blue-hour', 'night', 'fog']);
export const WEATHER_NAMES = Object.freeze({ morning: 'Early morning', clear: 'Clear afternoon', golden: 'Golden hour', dusk: 'Wet dusk', 'blue-hour': 'Blue hour', night: 'Night', fog: 'Marine fog' });
