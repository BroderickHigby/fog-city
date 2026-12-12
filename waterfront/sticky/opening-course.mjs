// The first 2.3 km of the northbound drive, with its own grid, gates and beginner field.
// Pier 39 is on the right after the left bend onto Beach St. The route continues to
// Powell St to give the field room to slow down beyond the line.
export const OPENING_PACE = 0.66;

export const OPENING_COURSE = Object.freeze({
  id: 'opening', name: 'Ferry Building to Pier 39', short: 'Ferry Building · The Embarcadero · Pier 39',
  laps: 1, start: 60, runOut: 158, pace: OPENING_PACE, opening: true,
  stops: Object.freeze([['n24550000', 'Ferry Building'], ['n25475000', 'Pier 39'], ['n25477000', 'Beach St'], ['n25479000', 'Beach St at Powell St']]),
});

/**
 * Metres on the northbound route at each sight's nearest point. Pier 1 uses the
 * landward edge of the surveyed deck in south-waterfront/sites.mjs. The line
 * faces the Pier 39 entrance in sights/views.mjs near Stockton St. Coit Tower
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
