// The first 4.8 km of the northbound drive. Leave the rest of the first Marina
// Boulevard straight clear beyond the line for the player's first passenger.
// (1 until the race moves of 2026-12-23, race/moves.mjs: this keeps the first race as hard as it was, field-table.mjs)
// (1.018 until 2026-12-29: on the level streets he won 1 of 60 races, on the level sidewalks 4 of 60; at this pace 16 of 60)
export const OPENING_PACE = .998;

export const OPENING_COURSE = Object.freeze({
  id: 'opening', name: 'Ferry Building to Marina Boulevard', short: 'Ferry Building · Pier 39 · Marina Blvd',
  laps: 1, start: 60, runOut: 347, pace: OPENING_PACE, opening: true,
  stops: Object.freeze([['n24550000', 'Ferry Building'], ['n25475000', 'Pier 39'], ['n26759000', 'Fort Mason'], ['n26791000', 'Marina Blvd']]),
});

/**
 * Metres on the northbound route at each sight's nearest point. Pier 1 uses the
 * landward edge of the surveyed deck in south-waterfront/sites.mjs. Pier 39, Pier 41, the
 * crab sign and the Hyde St turnaround use targets in sights/views.mjs. Coit Tower
 * looks over Pier 27, so announce it a few seconds before the terminal.
 */
export const OPENING_SIGHTS = Object.freeze([
  { id: 'ferry-building', name: 'Ferry Building', line: 'Clock tower on the right', lat: 37.7954097, lon: -122.3936604, s: 209 },
  { id: 'pier1', name: 'Pier 1', line: 'The long transit shed on the right', lat: 37.79676, lon: -122.39498, s: 399 },
  { id: 'pier7', name: 'Pier 7', line: 'Fishing pier on the right', lat: 37.7991, lon: -122.3966, s: 694 },
  { id: 'exploratorium', name: 'Exploratorium', line: 'Pier 15 on the right', lat: 37.8016, lon: -122.3976, s: 971 },
  { id: 'levis-plaza', name: "Levi's Plaza", line: 'Gardens on the left', lat: 37.8019, lon: -122.4015, s: 1197 },
  { id: 'coit-tower', name: 'Coit Tower', line: 'Telegraph Hill on the left', lat: 37.8024296, lon: -122.4058474, s: 1381 },
  { id: 'cruise-terminal', name: 'Cruise Terminal', line: 'Pier 27 on the right', lat: 37.8054, lon: -122.4023, s: 1541 },
  { id: 'alcatraz-landing', name: 'Alcatraz Landing', line: 'Pier 33 on the right', lat: 37.8066, lon: -122.4040, s: 1740 },
  { id: 'pier39', name: 'Pier 39', line: 'Wharf entrance on the right', lat: 37.808357, lon: -122.41064, s: 2334 },
  { id: 'pier41', name: 'Pier 41', line: 'Ferry terminal to the right', lat: 37.8090595, lon: -122.4121954, s: 2458 },
  { id: 'fishermans-wharf', name: "Fisherman's Wharf", line: 'Crab stands to the right', lat: 37.8083297, lon: -122.4157038, s: 2639 },
  { id: 'hyde-beach-turnaround', name: 'Hyde Street', line: 'Cable car turnaround to the right', lat: 37.8069873, lon: -122.4209266, s: 3458 },
  { id: 'ghirardelli', name: 'Ghirardelli Square', line: 'Chocolate factory to the right', lat: 37.8059, lon: -122.4229, s: 3652 },
  { id: 'fort-mason', name: 'Fort Mason', line: 'The old piers to the right', lat: 37.8063, lon: -122.4310, s: 4680 },
].map(Object.freeze));
/** A sight's name shows this many metres before the course passes it, for this many seconds. */
export const SIGHT_SHOW = Object.freeze({ lead: 90, seconds: 3.2 });

/**
 * The sight to name now: the last one whose metre (less the lead) the car has passed, while it is
 * within `window` m of that point; else null. `best` is the player's counted course metre.
 */
export function sightAt(best, sights = OPENING_SIGHTS, window = 170) {
  let found = null;
  for (const sight of sights) if (best >= sight.s - SIGHT_SHOW.lead) found = sight;
  return found && best - (found.s - SIGHT_SHOW.lead) <= window ? found : null;
}

/** The opening is the game's start when the page names no place to start (no view, sight, photo or flight). */
export function openingWanted(params) {
  if (params.get('opening') === '0') return false;
  if (params.get('opening') === '1') return true;
  // (test and review runs (?perf) start where they say, as before; ?opening=1 opts them in)
  if (params.has('perf')) return false;
  return !['view', 'sight', 'photo', 'reviewCamera', 'buildingId', 'fly', 'lat', 'tune'].some((k) => params.has(k));
}

/**
 * Does the start menu have to move the car onto the opening grid? Not when it already stands there (main.js
 * starts the game on the grid) and not within `reach` m of it: with `?cab=<sports id>` the sports car is on the
 * grid and the taxi waits 8 m behind it, and moving the taxi would put one car inside the other.
 */
export const GRID_REACH_M = 12;
export function needsGridPlace(at, grid, reach = GRID_REACH_M) {
  if (!grid) return false;
  if (!at || !Number.isFinite(at.x) || !Number.isFinite(at.z)) return true;
  return Math.hypot(at.x - grid.x, at.z - grid.z) > reach;
}
