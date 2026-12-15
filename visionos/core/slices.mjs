// The drives the visionOS app can load. A slice is a stretch of the web game's own north route
// (waterfront/route.mjs, the race course of waterfront/race/course.mjs) with everything the car
// step needs within `buffer` metres of it, exported from the game by visionos/tools/export-slice.mjs.
// Pure data: no three.js, no DOM.

export const EMBARCADERO = Object.freeze({
  id: 'embarcadero',
  name: 'Ferry Building to Pier 39',
  short: 'The Embarcadero · Ferry Building · Pier 39',
  // Route metres the drive covers. The route starts at the Ferry Building (metre 0); the
  // Embarcadero becomes Beach St at the North piers district (metre 2,200, Pier 39).
  from: 0,
  to: 2320,
  // The race grid's start metre (waterfront/race/course.mjs COURSE.start) and the right-hand grid
  // slot (COURSE.slot), where the opening race puts the player.
  start: 24,
  slot: 1.8,
  // The drive ends here: the foot of Pier 39, where the route turns into Beach St.
  finish: 2190,
  finishName: 'Pier 39',
  // Buildings, props, walls, kerbs and road edges within this many metres of the route are
  // exported for the car step. The core puts the car back on the route long before it gets here
  // (COURSE.onRoute, 25 m, in waterfront/race/course.mjs).
  buffer: 160,
  // City tiles drawn within this many metres of the route (visionos/tools/export-scene.py).
  drawRadius: 1100,
  // Landmark models (content/landmarks.json) placed within this many metres: the skyline and the Bay Bridge.
  skylineRadius: 3500,
});

export const SLICES = Object.freeze({ embarcadero: EMBARCADERO });
