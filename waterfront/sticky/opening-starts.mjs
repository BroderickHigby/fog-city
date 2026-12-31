// Where the game opens (owner, 2026-12-24: "start me in a random race in a different part of the city, like Golden Gate
// Park or Lombard Street ... take advantage of San Francisco's hills"). Each entry is an opening race: the course it runs
// (race/courses.mjs, by id) and its words. The page picks one as it opens (menu-starts/index.js), so this file is
// in the menu's small script: plain data only, no road graph. race/opening-race.mjs builds the course from it.
import { OPENING_COURSE } from './opening-course.mjs';

/** The Ferry Building start: the first race of the ten-minute loop, and the start of every automated run. */
export const FERRY_START = 'ferry';

/**
 * id -> { course, place (where the race starts), to (the line, for the turn panel), short (the menu's line), mean }.
 * `mean`: the player's mean speed (m/s) from which the field stops waiting for him, and at which it is all there
 * (race/field.mjs FIRST_FIELD): a hill course is slower than the Embarcadero. Set from a new player's own mean on the
 * course (sticky/novice-race.mjs), in the same proportion as the Embarcadero's 34 to 41.
 * `ownStreets`: the race leaves the street tiles that come first (load-time/start-area.mjs), so the page reads those of this race
 * beside them (load-time/start-streets.mjs). A phone waits for the whole city.
 * `resting`: never drawn, only named in the address. Its course comes back to where it began, which felt like driving round one
 * big square (owner, 2026-12-25); it is drawn again once the course is a trip from one place to another.
 */
export const OPENING_STARTS = Object.freeze({
  [FERRY_START]: Object.freeze({ course: OPENING_COURSE.id, place: 'Ferry Building', to: 'Marina Blvd', short: OPENING_COURSE.short, mean: null }),
  'russian-hill': Object.freeze({ course: 'hills', place: 'Russian Hill', to: 'Bay St', short: 'Russian Hill · over the crests of Filbert St', mean: Object.freeze([29.5, 35.5]), resting: true }),
  lombard: Object.freeze({ course: 'lombard', place: 'Lombard Street', to: 'Bay St', short: 'Lombard Street · up the cable car hill', mean: Object.freeze([27.5, 33]), resting: true }),
  'golden-gate': Object.freeze({ course: 'golden-gate', place: 'Golden Gate Bridge', to: 'Baker Beach', short: 'Presidio · under the Golden Gate Bridge', mean: Object.freeze([30.5, 37]) }),
  divisadero: Object.freeze({ course: 'divisadero', place: 'Pacific Heights', to: 'Marina Green', short: 'Pacific Heights · Divisadero St hill jumps to the Marina', mean: Object.freeze([32.2, 39]), ownStreets: true }),
  'golden-gate-park': Object.freeze({ course: 'jfk', place: 'Golden Gate Park', to: 'Ocean Beach', short: 'Golden Gate Park · JFK Drive to Ocean Beach', mean: Object.freeze([34, 41]), ownStreets: true }),
  california: Object.freeze({ course: 'california', place: 'California Street', to: 'Drumm St', short: 'California Street · over Nob Hill and down to the bay', mean: Object.freeze([35.5, 42.5]) }),
  market: Object.freeze({ course: 'market', place: 'Market Street', to: 'Ferry Building', short: 'Market Street · Twin Peaks to the Ferry Building', mean: Object.freeze([35, 42.5]), ownStreets: true }),
  'twin-peaks': Object.freeze({ course: 'twinpeaks', place: 'Twin Peaks', to: 'West Portal', short: 'Twin Peaks · down Portola Dr to West Portal', mean: Object.freeze([26.5, 32]), ownStreets: true }),
  chinatown: Object.freeze({ course: 'chinatown', place: 'Chinatown', to: 'Telegraph Hill', short: 'Chinatown · Dragon Gate to Telegraph Hill', mean: Object.freeze([30, 36]) }),
  fillmore: Object.freeze({ course: 'fillmore', place: 'Japantown', to: 'Marina Green', short: 'Fillmore Street · over the edge at Broadway', mean: Object.freeze([34, 41]), ownStreets: true }),
  'north-beach': Object.freeze({ course: 'columbus', place: 'North Beach', to: 'Montgomery St', short: 'Columbus Avenue · North Beach to the Pyramid', mean: Object.freeze([34.5, 41.5]) }),
});

/** The starts a page may draw. */
export const DRAWN_STARTS = Object.freeze(Object.keys(OPENING_STARTS).filter((id) => !OPENING_STARTS[id].resting));

/** The browser's record of the starts still to come: { last, left: [ids] }. */
export const STARTS_KEY = 'fog-city-starts.v1';

/**
 * The next start from the stored `record`: { id, record }. Every start comes once, in a random order, before any comes again, and
 * never the same one twice in a row. A browser with no record has only known the Ferry Building, so its first start is another.
 */
export function drawStart(record, random, ids = DRAWN_STARTS) {
  const last = ids.includes(record?.last) ? record.last : FERRY_START;
  let left = Array.isArray(record?.left) ? ids.filter((id) => record.left.includes(id) && id !== last) : [];
  if (!left.length) left = ids.filter((id) => id !== last);
  const id = left[Math.min(left.length - 1, Math.floor(random() * left.length))];
  return { id, record: { last: id, left: left.filter((other) => other !== id) } };
}

/**
 * The start this page asks for by itself, or null when it is to be drawn. `?start=<id>` names one, `?start=random`
 * draws. A page driven by a test tool opens at the Ferry Building unless it asks, so tests and measurements stay
 * comparable; so does an invitation to a friend's room, where the friends meet on the same grid.
 */
export function namedStart(params, automated = false) {
  const asked = params.get('start');
  if (asked === 'random') return null;
  if (asked !== null && Object.hasOwn(OPENING_STARTS, asked)) return asked;
  return automated || params.has('mp') || params.get('opening') === '1' ? FERRY_START : null;
}

/** The start of this page load, and the record kept for the next one. */
export function openingStartFor(params, { storage = null, random = Math.random, automated = false } = {}) {
  const named = namedStart(params, automated);
  if (named) return named;
  let record = null;
  try { record = JSON.parse(storage?.getItem(STARTS_KEY) ?? 'null'); } catch { /* a broken record is no record */ }
  const next = drawStart(record, random);
  try { storage?.setItem(STARTS_KEY, JSON.stringify(next.record)); } catch { /* no storage: drawn afresh each visit */ }
  return next.id;
}
