// Pick the street before the game loads, so the menu and the first playable frame agree. The default race starts at the
// Ferry Building. Without the opening race, use Marina Green. A poster stands in front of every start while it loads.
// See ./index.js for the page binding and ./loading-photo.mjs for the loading screen.

import { openingWanted } from '../sticky/opening-course.mjs';
import { FERRY_START, OPENING_STARTS, openingStartFor } from '../sticky/opening-starts.mjs';

/** The waterfront starts of the menu: id -> name (start-menu.js lists them from here). */
export const WATERFRONT_STARTS = Object.freeze({
  ferry: 'Ferry Building', wharf: 'Fisherman’s Wharf', fort: 'Fort Mason',
  marina: 'Marina Green', crissy: 'Crissy Field', 'fort-point': 'Fort Point',
  'south-beach': 'South Beach', ballpark: 'Oracle Park',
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
 * The first race's grid, The Embarcadero by the Ferry Building (sticky/opening-course.mjs): where a page with no chosen start
 * begins while the opening race is offered (first-race polish 2026-12-03: the menu and the race's start line are one place).
 * Not a `?view=` id: main.js starts on the grid itself.
 */
export const OPENING_START = 'race-grid';

/** The start's name for the menu, or null when this file does not know it. */
export const startName = (id, race = FERRY_START) => (id === OPENING_START ? OPENING_STARTS[race].short : WATERFRONT_STARTS[id] ?? NEIGHBORHOOD_STARTS[id] ?? null);

/** URL parameters that set their own start or camera: with any of them the page picks nothing. */
export const OWN_START = Object.freeze(['sight', 'photo', 'tune', 'reviewCamera']);

/**
 * The start for this page load: { id, chosen } or null (a sight, a photo or a race-feel URL has its own).
 * `?view=<id>` is the player's own choice; with no view, the opening race's grid while that race is
 * offered (opening-course.mjs openingWanted), else DEFAULT_START. `race`: which opening race that is (its id in
 * sticky/opening-starts.mjs), drawn by the page (./index.js).
 */
export function pickStart(params, race = () => FERRY_START) {
  if (OWN_START.some((key) => params.has(key))) return null;
  const view = params.get('view');
  if (view) return { id: view, chosen: true };
  return openingWanted(params) ? { id: OPENING_START, chosen: false, opening: true, race: race() } : { id: DEFAULT_START, chosen: false };
}

/** The opening race this page load begins with (its id in sticky/opening-starts.mjs), or null: the page starts somewhere else. */
export function firstRace(params, options) {
  if (OWN_START.some((key) => params.has(key)) || params.get('view')) return null;
  return openingWanted(params) ? openingStartFor(params, options) : null;
}

/**
 * The poster in front of every start while it loads (./loading-photo.mjs): poster.webp, poster.phone.webp and
 * poster.preview.webp, made by scripts/qa/waterfront/poster.mjs. An opening race has one of its own place, with the same three
 * files in posters/ (./index.js). [width, height] in pixels. It is as wide as a phone held
 * sideways (about 2.2 : 1), so a screen cuts its sides and never its height. A phone holds no more pixels of it than of a
 * 1280 x 720 picture. The preview, a soft first view of 0.4 kB, stands in the page itself (../build.mjs).
 */
export const POSTER = Object.freeze({ wide: Object.freeze([1920, 864]), phone: Object.freeze([1440, 648]), preview: Object.freeze([40, 18]) });

/** The copy for a screen whose shorter side is `shortSide` CSS pixels: phones get the smaller one. */
export const posterSize = (shortSide) => (shortSide > 0 && shortSide < 600 ? 'phone' : 'wide');
