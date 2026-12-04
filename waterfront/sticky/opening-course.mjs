// S0, the opening race (sticky plan, owner 2026-11-29: "start the game and then have a race along
// Embarcadero to the ferry building with all the sights and scenes"). A course for the race's own
// course system (race/courses.mjs registers it with one line). Pure: no three.js, no DOM.
//  - The grid stands on Beach St at Powell St, beside Pier 39 and Fisherman's Wharf, facing east.
//  - The one easy drift corner: Beach St right onto The Embarcadero at Pier 39 (about 40 degrees),
//    300 m after the line, wide (11 m into 8 m) and taken at about 30 m/s.
//  - Then 2.1 km south on The Embarcadero, the bay on the left and the skyline ahead, past the piers
//    to the finish in front of the Ferry Building clock tower (the run-out goes on toward Mission St).
//  - The field's pace on it is low (OPENING_PACE): a new player finishes in the top three
//    (sticky/novice-race.mjs and first-race.spec-node.mjs check it over seeded races).
import { gradeOpening } from './opening-grade.mjs';

/** The field's pace on the opening course (courses.mjs `pace`): a share of each rival's usual pace. */
export const OPENING_PACE = 0.66;

export const OPENING_COURSE = Object.freeze({
  id: 'opening', name: 'Pier 39 to the Ferry Building', short: 'Pier 39 · The Embarcadero · Ferry Building', laps: 1, start: 60, runOut: 205,
  pace: OPENING_PACE, opening: true,
  // (world.mjs grades a course's carriageway smooth; this one from `gradeFrom` m, the Embarcadero's
  // southbound carriageway, and with its own step (opening-grade.mjs): every sample the north course's
  // carriageway reaches is put back, so the north race keeps its ground)
  gradeFrom: 300, grade: gradeOpening,
  // (Beach St at Powell St, east past Stockton St to Pier 39, then The Embarcadero south: the route
  // builder takes the southbound carriageway, the game's north route in reverse)
  stops: Object.freeze([['n25479000', 'Beach St at Powell St'], ['n25477000', 'Beach St'], ['n25475000', 'Pier 39'], ['n24550000', 'Ferry Building']]),
});

/**
 * The sights the opening race passes, in order: name, a short line, which side, and the course
 * metre where the name shows (the point of the course nearest the sight, `at`, less `lead` m).
 * Positions are latitude and longitude (src/geo/project.ts toLocal); `s` is checked against the
 * built course in opening-course.spec-node.mjs (Coit Tower stands inland of Pier 27: its name waits
 * 150 m so the two names do not meet).
 */
export const OPENING_SIGHTS = Object.freeze([
  Object.freeze({ id: 'pier39', name: 'Pier 39', line: 'The sea lions, on your left', lat: 37.8087, lon: -122.4098, s: 240 }),
  Object.freeze({ id: 'alcatraz-landing', name: 'Alcatraz Landing', line: 'Pier 33 · the island ferry', lat: 37.8066, lon: -122.4040, s: 745 }),
  Object.freeze({ id: 'cruise-terminal', name: 'Cruise Terminal', line: 'Pier 27', lat: 37.8054, lon: -122.4023, s: 943 }),
  Object.freeze({ id: 'coit-tower', name: 'Coit Tower', line: 'Up on Telegraph Hill, on your right', lat: 37.8024296, lon: -122.4058474, s: 1090 }),
  Object.freeze({ id: 'levis-plaza', name: 'Greenwich Plaza', line: 'On your right', lat: 37.8019, lon: -122.4015, s: 1283 }),
  Object.freeze({ id: 'exploratorium', name: 'The science museum', line: 'Pier 15, on your left', lat: 37.8016, lon: -122.3976, s: 1507 }),
  Object.freeze({ id: 'pier7', name: 'Pier 7', line: 'The long fishing pier', lat: 37.7991, lon: -122.3966, s: 1786 }),
  Object.freeze({ id: 'ferry-building', name: 'Ferry Building', line: 'The clock tower · the finish', lat: 37.7954097, lon: -122.3936604, s: 2272 }),
]);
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
