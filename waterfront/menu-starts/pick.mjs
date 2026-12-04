// Where the game starts, known before anything loads (owner, 2026-12-04: "we're loading the game in like the
// marina, and then we're actually reloading it again in like the Embarcadero ... make sure that wherever they show
// up on the map is where the game starts ... the game doesn't need to start in a random part of the city ... we can
// have them start in the marina"). The loading screen was one picture of Marina Boulevard for every start, and the
// start itself was drawn later, somewhere else in the city. Now a page with no chosen start begins at Marina Green:
// the loading picture is that very spot (./stills/marina-<day|night>.webp, made from the game by
// scripts/qa/waterfront/start-stills.mjs), the menu names it at once, and the game loads and starts there. A start
// the player chose in the menu has no picture: the menu shows its name over its own dark ground, never another place.
// Pure: no DOM, no clock. The page side is ./index.js.

import { openingWanted } from '../sticky/opening-course.mjs';

/** The waterfront starts of the menu: id -> name (start-menu.js lists them from here). */
export const WATERFRONT_STARTS = Object.freeze({
  ferry: 'Ferry Building', wharf: 'Fisherman’s Wharf', fort: 'Fort Mason',
  marina: 'Marina Green', crissy: 'Crissy Field', 'fort-point': 'Fort Point',
  'south-beach': 'South Beach', ballpark: 'Carpool Park',
});

/** The named neighborhood streets (city-dispatch.mjs cityStarts has the same names: the spec checks). */
export const NEIGHBORHOOD_STARTS = Object.freeze({
  'chestnut-shops': 'Marina · Chestnut Street restaurants',
  'filbert-crest': 'Russian Hill · Filbert Street',
  'lincoln-boulevard': 'Presidio · Lincoln Boulevard',
  mission: 'Mission · Valencia Street',
  'hayes-valley': 'Hayes Valley · Hayes Street',
  'north-beach': 'North Beach · Columbus Avenue',
  'pacific-heights': 'Pacific Heights · Fillmore Street',
  'inner-richmond': 'Inner Richmond · Clement Street',
  castro: 'Castro · Castro Street',
  'inner-sunset': 'Inner Sunset · Irving Street',
});

/** Where a page with no chosen start begins. */
export const DEFAULT_START = 'marina';

/**
 * The first race's grid, Beach St by Pier 39 (sticky/opening-course.mjs): where a page with no chosen start
 * begins while the opening race is offered (first-race polish 2026-12-03: the loading picture, the menu and the
 * race's start line are one place). Not a `?view=` id: main.js starts on the grid itself.
 */
export const OPENING_START = 'race-grid';

/** The starts that have a loading picture. */
export const STILL_STARTS = Object.freeze([DEFAULT_START, OPENING_START]);

/** The start's name for the menu, or null when this file does not know it. */
export const startName = (id) => (id === OPENING_START ? 'Pier 39 · The Embarcadero · Ferry Building' : WATERFRONT_STARTS[id] ?? NEIGHBORHOOD_STARTS[id] ?? null);

/** URL parameters that set their own start or camera: with any of them the page picks nothing. */
export const OWN_START = Object.freeze(['sight', 'photo', 'tune', 'reviewCamera']);

/**
 * The start for this page load: { id, chosen } or null (a sight, a photo or a race-feel URL has its own).
 * `?view=<id>` is the player's own choice; with no view, the opening race's grid while that race is
 * offered (opening-course.mjs openingWanted), else DEFAULT_START.
 */
export function pickStart(params) {
  if (OWN_START.some((key) => params.has(key))) return null;
  const view = params.get('view');
  if (view) return { id: view, chosen: true };
  return openingWanted(params) ? { id: OPENING_START, chosen: false, opening: true } : { id: DEFAULT_START, chosen: false };
}

/** The loading picture's light for a weather id: the two the pictures are made in. */
export const startLook = (weather) => (weather === 'night' || weather === 'blue-hour' ? 'night' : 'day');

/** The loading picture's file for a start, or null when it has none (the page then shows no street at all). */
export const startStill = (id, weather) => (STILL_STARTS.includes(id) ? `${id}-${startLook(weather)}.webp` : null);
