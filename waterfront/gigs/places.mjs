// The places a gig can name (waterfront/gigs): the city's 41 districts under the names the map (L) prints,
// and the Playground's own districts and kinds as its list shows them. Data and small lookups: no DOM.
//
// A gig says "Drive 12 new blocks in the Mission" or "Win a medal on Russian Hill", so each place has two
// forms: `name` (the noun: "the Mission") and `at` (where: "in the Mission"). A city district also has a
// point on a street near its middle (a waypoint that always lands on a road), and what a car may drive
// there: `blocks` and `km`. places.spec-node.mjs counts those again on the real road graph.

/** [id, name, at, x, z, blocks, km]: the ids of public/tiles/sf/districts.json. */
const CITY = [
  ['bayview-hunters-point', 'Bayview Hunters Point', 'in Bayview Hunters Point', 658, 7123, 1184, 145.7],
  ['bernal-heights', 'Bernal Heights', 'in Bernal Heights', -1941, 6048, 601, 63.4],
  ['castro-upper-market', 'the Castro', 'in the Castro', -3698, 3677, 393, 43.7],
  ['chinatown', 'Chinatown', 'in Chinatown', -1149, -107, 237, 15.2],
  ['excelsior', 'the Excelsior', 'in the Excelsior', -3388, 8587, 558, 63.4],
  ['financial-district-south-beach', 'the Financial District', 'in the Financial District', -302, 598, 523, 55.6],
  ['glen-park', 'Glen Park', 'in Glen Park', -3753, 6218, 226, 30.2],
  ['golden-gate-park', 'Golden Gate Park', 'in Golden Gate Park', -7815, 2925, 174, 35.9],
  ['haight-ashbury', 'Haight Ashbury', 'in Haight Ashbury', -4511, 3013, 203, 23],
  ['hayes-valley', 'Hayes Valley', 'in Hayes Valley', -3061, 2303, 258, 26.1],
  ['inner-richmond', 'the Inner Richmond', 'in the Inner Richmond', -6358, 1623, 217, 29.6],
  ['inner-sunset', 'the Inner Sunset', 'in the Inner Sunset', -6220, 4105, 447, 59.8],
  ['japantown', 'Japantown', 'in Japantown', -3577, 1166, 55, 6.4],
  ['lakeshore', 'Lakeshore', 'in Lakeshore', -8053, 8237, 260, 48.3],
  ['lincoln-park', 'Lincoln Park', 'in Lincoln Park', -9478, 1162, 25, 5.3],
  ['lone-mountain-usf', 'Lone Mountain', 'in Lone Mountain', -4930, 1965, 228, 24.8],
  ['marina', 'the Marina', 'in the Marina', -3760, -692, 410, 48.4],
  ['mclaren-park', 'McLaren Park', 'in McLaren Park', -2373, 8514, 35, 8.7],
  ['mission', 'the Mission', 'in the Mission', -1910, 3889, 886, 104.8],
  ['mission-bay', 'Mission Bay', 'in Mission Bay', -36, 2680, 250, 33.9],
  ['nob-hill', 'Nob Hill', 'on Nob Hill', -1870, 465, 254, 22.9],
  ['noe-valley', 'Noe Valley', 'in Noe Valley', -3439, 5165, 373, 46.2],
  ['north-beach', 'North Beach', 'in North Beach', -1342, -1029, 305, 24.7],
  ['oceanview-merced-ingleside', 'Oceanview', 'in Oceanview', -5859, 8711, 391, 54],
  ['outer-mission', 'the Outer Mission', 'in the Outer Mission', -4361, 8315, 504, 62.4],
  ['outer-richmond', 'the Outer Richmond', 'in the Outer Richmond', -8713, 1965, 503, 72.1],
  ['pacific-heights', 'Pacific Heights', 'in Pacific Heights', -3640, 543, 290, 33.6],
  ['portola', 'the Portola', 'in the Portola', -1329, 7609, 345, 48.7],
  ['potrero-hill', 'Potrero Hill', 'on Potrero Hill', 40, 4059, 380, 50.6],
  ['presidio', 'the Presidio', 'in the Presidio', -6357, -314, 445, 71.2],
  ['presidio-heights', 'Presidio Heights', 'in Presidio Heights', -5104, 1063, 170, 22.8],
  ['russian-hill', 'Russian Hill', 'on Russian Hill', -2257, -566, 293, 26.2],
  ['seacliff', 'Seacliff', 'in Seacliff', -8249, 990, 73, 7.8],
  ['south-of-market', 'South of Market', 'South of Market', -1054, 2027, 413, 47.5],
  ['sunset-parkside', 'the Sunset', 'in the Sunset', -8719, 5282, 1208, 178.1],
  ['tenderloin', 'the Tenderloin', 'in the Tenderloin', -1945, 1382, 231, 21.7],
  // (no street joins the island to the city's road graph: a car gets there only by the map's "Jump there")
  ['treasure-island', 'Treasure Island', 'on Treasure Island', 2171, -2749, 298, 47.3, false],
  ['twin-peaks', 'Twin Peaks', 'on Twin Peaks', -4940, 4760, 185, 24.8],
  ['visitacion-valley', 'Visitacion Valley', 'in Visitacion Valley', -1470, 9184, 246, 28.6],
  ['west-of-twin-peaks', 'West of Twin Peaks', 'West of Twin Peaks', -5831, 6749, 1248, 152.8],
  ['western-addition', 'the Western Addition', 'in the Western Addition', -3252, 1485, 263, 29.6],
];

/** The city's districts: { id, name, at, x, z, blocks, km, drive (a car can drive there from the rest of the city) }. */
export const DISTRICTS = Object.freeze(CITY.map(([id, name, at, x, z, blocks, km, drive = true]) => Object.freeze({ id, name, at, x, z, blocks, km, drive })));
const BY_ID = new Map(DISTRICTS.map((d) => [d.id, d]));
export const districtOf = (id) => BY_ID.get(id) ?? null;

/** The Playground's districts (playground/challenges.mjs DISTRICTS), as the map's list heads them. */
export const PLAYGROUND_DISTRICTS = Object.freeze({
  embarcadero: Object.freeze({ name: 'the Embarcadero', at: 'on the Embarcadero' }),
  wharf: Object.freeze({ name: 'Fisherman\'s Wharf', at: 'at Fisherman\'s Wharf' }),
  telegraph: Object.freeze({ name: 'Telegraph Hill', at: 'on Telegraph Hill' }),
  russian: Object.freeze({ name: 'Russian Hill', at: 'on Russian Hill' }),
  marina: Object.freeze({ name: 'the Marina', at: 'in the Marina' }),
  presidio: Object.freeze({ name: 'the Presidio', at: 'in the Presidio' }),
  ggp: Object.freeze({ name: 'Golden Gate Park', at: 'in Golden Gate Park' }),
  soma: Object.freeze({ name: 'SoMa', at: 'in SoMa' }),
  civic: Object.freeze({ name: 'Civic Center', at: 'at Civic Center' }),
  alamo: Object.freeze({ name: 'Alamo Square', at: 'at Alamo Square' }),
  nob: Object.freeze({ name: 'Nob Hill', at: 'on Nob Hill' }),
});

/** The Playground's kinds (playground/challenges.mjs KINDS): `name` one of them, `at` a medal won there. */
export const PLAYGROUND_KINDS = Object.freeze({
  jump: Object.freeze({ name: 'stunt jump', at: 'on a stunt jump' }),
  trial: Object.freeze({ name: 'time trial', at: 'in a time trial' }),
  delivery: Object.freeze({ name: 'delivery', at: 'on a delivery' }),
  drift: Object.freeze({ name: 'drift zone', at: 'in a drift zone' }),
  trap: Object.freeze({ name: 'speed trap', at: 'at a speed trap' }),
  photo: Object.freeze({ name: 'photo hunt', at: 'on a photo hunt' }),
});

/**
 * Where a Playground district is, in words. The Playground may gain a district this table does not know:
 * when its id is one of the city's it takes that name, else there is none (and no gig names it).
 */
export const playgroundPlace = (id) => PLAYGROUND_DISTRICTS[id] ?? (BY_ID.has(id) ? { name: BY_ID.get(id).name, at: BY_ID.get(id).at } : null);

/** The district milestones streets-driven tells (the `district` event's percent). */
export const MILESTONES = Object.freeze([25, 50, 75, 100]);
/** The next milestone above `percent`, or null at 100. */
export const nextMilestone = (percent = 0) => MILESTONES.find((m) => m > percent) ?? null;

/**
 * Blocks of a district that are surely not driven yet, from the last milestone it told (`percent`: 0 when it
 * told none). A district that passed 25 % may stand at 49 %: only what lies above its next milestone is sure.
 */
export function blocksLeft(district, percent = 0) {
  const next = nextMilestone(percent);
  return next === null ? 0 : Math.floor(district.blocks * (1 - next / 100));
}

/** `list` nearest first from `here` ({ x, z }); with no place to measure from, the order it came in. */
export function nearestFirst(list, here) {
  if (!here || !Number.isFinite(here.x) || !Number.isFinite(here.z)) return [...list];
  return list.map((p, i) => ({ p, i, d: Math.hypot(p.x - here.x, p.z - here.z) })).sort((a, b) => a.d - b.d || a.i - b.i).map((o) => o.p);
}
