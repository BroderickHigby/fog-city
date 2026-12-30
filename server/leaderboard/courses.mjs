// The race courses the board accepts, and the fastest time a person can drive each one.
// Ids match waterfront/race/courses.mjs. A submitted time under the floor is refused.
// The floors are set below any honest run (course length at about 70 m/s, boost included).
// Tune them from real fastest runs once the board has data.
export const COURSES = Object.freeze({
  north: Object.freeze({ name: 'Ferry Building to the Marina', floorMs: 45_000 }),
  wharf: Object.freeze({ name: "Fisherman's Wharf sprint", floorMs: 25_000 }),
  ggp: Object.freeze({ name: 'Golden Gate Park loop', floorMs: 60_000 }),
  // A 2.81 km loop on the current road graph (40 s at 70 m/s).
  hills: Object.freeze({ name: 'Russian Hill', floorMs: 35_000 }),
  alamo: Object.freeze({ name: 'Alamo Square and the Panhandle', floorMs: 25_000 }),
  ocean: Object.freeze({ name: 'Ocean Beach circuit', floorMs: 30_000 }),
  'south-beach': Object.freeze({ name: 'South Beach sprint', floorMs: 35_000 }),
  // The iconic courses (2026-12-15), floors under each course length at 70 m/s.
  'golden-gate': Object.freeze({ name: 'Golden Gate sprint', floorMs: 45_000 }),
  castro: Object.freeze({ name: 'Castro and Dolores Park', floorMs: 25_000 }),
  // (2.06 km through Chinatown and uphill: 25 s is over 80 m/s, which no honest run reaches; also the daily floor's quickest race)
  coit: Object.freeze({ name: 'Chinatown to Telegraph Hill', floorMs: 25_000 }),
  lombard: Object.freeze({ name: 'Lombard Street', floorMs: 40_000 }),
  // (2026-12-25: 3.06 km, 43.7 s at 70 m/s, and 5.95 km, 85 s)
  california: Object.freeze({ name: 'California Street', floorMs: 40_000 }),
  market: Object.freeze({ name: 'Market Street', floorMs: 75_000 }),
  // (2.22 km, 31.7 s at 70 m/s. The game's course of this id is not on GitHub yet: the length is the owner's figure)
  opening: Object.freeze({ name: 'Opening race', floorMs: 30_000 }),
  // The Presidio run (waterfront/sticky/presidio-run.mjs): the opening race (5.2 km) and the fare from Marina Blvd
  // to Fort Point (4.1 km), timed green light to drop-off. 9.3 km at 70 m/s is 133 s, and the rider boards and gets out.
  'presidio-run': Object.freeze({ name: 'Ferry Building to Fort Point', floorMs: 150_000 }),
  // The long flat races for a smart trainer (issue 840), floors under each course length at 70 m/s:
  // 10.30 km is 147 s, 2 laps of 11.17 km is 319 s, 10.88 km is 155 s.
  'park-beach': Object.freeze({ name: 'Golden Gate Park to Lake Merced', floorMs: 140_000 }),
  'ocean-loop': Object.freeze({ name: 'Great Highway loop', floorMs: 300_000 }),
  'geary-beach': Object.freeze({ name: 'Geary Boulevard to the beach', floorMs: 150_000 }),
});

/** The longest time the board stores: 30 minutes. */
export const MAX_TIME_MS = 30 * 60_000;
