// The drives the visionOS app can load. A slice is a stretch of the web game's own north route
// (waterfront/route.mjs, the race course of waterfront/race/course.mjs) with everything the car
// step needs within `buffer` metres of it, exported from the game by visionos/tools/export-slice.mjs.
// Pure data: no three.js, no DOM.

/** A slice whose `finish` is this ends on the opening course's own line (the exporter writes the metre). */
export const COURSE_LINE = 'course';

export const EMBARCADERO = Object.freeze({
  id: 'embarcadero',
  // (the opening course's own name: waterfront/sticky/opening-course.mjs OPENING_COURSE; the exporter checks it)
  name: 'Ferry Building to Marina Boulevard',
  short: 'Ferry Building · Pier 39 · Marina Blvd',
  // Route metres the drive covers. The route starts at the Ferry Building (metre 0), runs up the
  // Embarcadero to Pier 39 (metre 2,200), through Fisherman's Wharf and past Aquatic Park, over
  // Fort Mason and down to Marina Boulevard. `to` leaves the car 160 m to pull up in past the line.
  from: 0,
  to: 5030,
  // The race grid's start metre (waterfront/race/course.mjs COURSE.start) and the right-hand grid
  // slot (COURSE.slot), where the opening race puts the player.
  start: 24,
  slot: 1.8,
  // The drive ends on the opening race's own line, on Marina Boulevard (4.87 km).
  finish: COURSE_LINE,
  finishName: 'Marina Boulevard',
  // Buildings, props, walls, kerbs and road edges within this many metres of the route are
  // exported for the car step. The core puts the car back on the route long before it gets here
  // (COURSE.onRoute, 25 m, in waterfront/race/course.mjs).
  buffer: 160,
  // Moving traffic (waterfront/traffic.mjs). The game steps its cars within 420 m of the player and
  // lets a car join a street up to 410 m away, so the slice carries for them, beyond `buffer`: the
  // ground and the buildings that reach into a street (within `band` m of its kerb line) out to
  // `ground` m of the route; signals, stop lines and stop signs to `rules` m; and the street graph
  // to `graph` m, far enough that every exit within `sure` m (as far as a car's way ahead is read)
  // leads on or nowhere exactly as it does in the whole city. The exporter checks each of these.
  traffic: Object.freeze({ ground: 560, band: 1.5, rules: 700, graph: 3000, sure: 2000 }),
  // City tiles drawn within this many metres of the route (visionos/tools/export-scene.py).
  drawRadius: 1100,
  // Landmark models (content/landmarks.json) placed within this many metres: the skyline and the Bay Bridge.
  skylineRadius: 3500,
  // The ride the game offers after the opening race (waterfront/marina-fare.mjs makeMarinaFare): from
  // Marina Boulevard by the line to Martin Luther King Jr Drive in Golden Gate Park, 8.6 km over the
  // city's streets. The slice carries everything above along its way too, to `runOut` metres past the
  // end of the drop's street.
  parkRide: Object.freeze({ runOut: 160 }),
  // The game's other courses the drive races (waterfront/race/courses.mjs COURSES, by id; the game's
  // course list, race/index.js createCourseMenu, offers them all). The slice carries everything above
  // along each one's route too.
  courses: Object.freeze(['wharf']),
});

export const SLICES = Object.freeze({ embarcadero: EMBARCADERO });

/**
 * The points of the drive's streets as a slice records them, for the tools that measure how near
 * something is to the drive without making a core: the course's itinerary (all of it), the park
 * ride's streets (each whole), where the slice carries that ride, and the other courses' streets.
 */
export function wayPoints(slice) {
  const out = [];
  for (const e of slice.itinerary.edges) for (const p of e.points) out.push(p);
  const park = new Set(slice.drive.parkRide?.streets ?? []);
  for (const r of slice.courses ?? []) for (const id of r.streets) park.add(id);
  for (const e of slice.roads.edges) if (park.has(e.id)) for (const p of e.points) out.push(p);
  return out;
}
