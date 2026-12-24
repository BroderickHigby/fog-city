// Pick the street before the game loads so the loading picture, menu and first playable
// frame agree. The default race starts at the Ferry Building. Without the opening race,
// use Marina Green. A chosen street without a still of its own loads behind the first
// race's picture: that one has no menu over it that names the street.
// See ./index.js for the page binding, ./loading-photo.mjs for the loading screen and
// scripts/qa/waterfront/start-stills.mjs for captures.

import { openingWanted, OPENING_COURSE } from '../sticky/opening-course.mjs';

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
 * begins while the opening race is offered (first-race polish 2026-12-03: the loading picture, the menu and the
 * race's start line are one place). Not a `?view=` id: main.js starts on the grid itself.
 */
export const OPENING_START = 'race-grid';

/** The starts that have a loading picture. */
export const STILL_STARTS = Object.freeze([DEFAULT_START, OPENING_START]);

/** The start's name for the menu, or null when this file does not know it. */
export const startName = (id) => (id === OPENING_START ? OPENING_COURSE.short : WATERFRONT_STARTS[id] ?? NEIGHBORHOOD_STARTS[id] ?? null);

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

/** The lights the pictures are made in. */
export const STILL_LOOKS = Object.freeze(['day', 'night', 'golden']);

/** The loading picture's light for a weather id. */
export const startLook = (weather) => (weather === 'night' || weather === 'blue-hour' ? 'night' : weather === 'golden' ? 'golden' : 'day');

/**
 * The two copies of each picture, [width, height] in pixels. Both are as wide as a phone held sideways (about 2.2 : 1):
 * the game keeps its camera's height of view on every screen, so the picture scaled to the screen's height and cut at
 * the sides is the first frame on any screen up to that width. The phone copy has as many pixels as the 1280 x 720
 * pictures before it, so a phone holds no more memory while it loads.
 */
export const STILL_SIZES = Object.freeze({ wide: Object.freeze([1920, 864]), phone: Object.freeze([1440, 648]) });

/** A soft first view of the opening's picture, [width, height]: 0.4 kB, so the build puts it in the page itself (../build.mjs). */
export const STILL_PREVIEW = Object.freeze([40, 18]);

/** The copy for a screen whose shorter side is `shortSide` CSS pixels: phones get the smaller one. */
export const stillSize = (shortSide) => (shortSide > 0 && shortSide < 600 ? 'phone' : 'wide');

/**
 * The file of one copy: <id>-<look>.webp, <id>-<look>.phone.webp or <id>-<look>.preview.webp with the taxi in it, and
 * <id>-<car>-<look>… with another car the player can drive (../player-car.mjs).
 */
export const stillFile = (id, look, size = 'wide', car = 'taxi') =>
  `${id}-${car === 'taxi' ? '' : car + '-'}${look}${size === 'wide' ? '' : '.' + size}.webp`;

/** A start's own picture, or null when it has none (a menu that names the start then stands on no street at all). */
export const startStill = (id, weather, size = 'wide', car = 'taxi') =>
  (STILL_STARTS.includes(id) ? stillFile(id, startLook(weather), size, car) : null);

/**
 * The picture of the loading screen: the start's own, else the first race's street in the same light. (Without one the city
 * was built in full view: cars, columns and stairs over no ground, on 17 of the menu's 18 starts.)
 */
export const loadingStill = (id, weather, size = 'wide', car = 'taxi') =>
  startStill(id, weather, size, car) ?? startStill(OPENING_START, weather, size, car);
