// The page side of ./pick.mjs: runs as the page opens (waterfront/index.html, before main.js), picks the start,
// puts that street's picture behind the menu and names it there. main.js imports `startPick` and starts the game
// at the same place.
import { pickStart, startName, startStill, stillSize } from './pick.mjs';
import { playerCar } from '../player-car.mjs';
import { startingWeatherFor } from '../art/presets.js';
import { attachLoadingPhoto } from './loading-photo.mjs';
import { openingStartFor } from '../sticky/opening-starts.mjs';
import '../load-time/bar.js'; // (the loading bar starts with the page, before the game module is in)

// (each named in full, so the build finds and ships them; scripts/qa/waterfront/start-stills.mjs makes them)
const STILLS = {
  'marina-day.webp': new URL('./stills/marina-day.webp', import.meta.url).href,
  'marina-day.phone.webp': new URL('./stills/marina-day.phone.webp', import.meta.url).href,
  'marina-night.webp': new URL('./stills/marina-night.webp', import.meta.url).href,
  'marina-night.phone.webp': new URL('./stills/marina-night.phone.webp', import.meta.url).href,
  'marina-golden.webp': new URL('./stills/marina-golden.webp', import.meta.url).href,
  'marina-golden.phone.webp': new URL('./stills/marina-golden.phone.webp', import.meta.url).href,
  'race-grid-day.webp': new URL('./stills/race-grid-day.webp', import.meta.url).href,
  'race-grid-day.phone.webp': new URL('./stills/race-grid-day.phone.webp', import.meta.url).href,
  'race-grid-night.webp': new URL('./stills/race-grid-night.webp', import.meta.url).href,
  'race-grid-night.phone.webp': new URL('./stills/race-grid-night.phone.webp', import.meta.url).href,
  'race-grid-golden.webp': new URL('./stills/race-grid-golden.webp', import.meta.url).href,
  'race-grid-golden.phone.webp': new URL('./stills/race-grid-golden.phone.webp', import.meta.url).href,
  'marina-foschia-spider-day.webp': new URL('./stills/marina-foschia-spider-day.webp', import.meta.url).href,
  'marina-foschia-spider-day.phone.webp': new URL('./stills/marina-foschia-spider-day.phone.webp', import.meta.url).href,
  'marina-foschia-spider-night.webp': new URL('./stills/marina-foschia-spider-night.webp', import.meta.url).href,
  'marina-foschia-spider-night.phone.webp': new URL('./stills/marina-foschia-spider-night.phone.webp', import.meta.url).href,
  'marina-foschia-spider-golden.webp': new URL('./stills/marina-foschia-spider-golden.webp', import.meta.url).href,
  'marina-foschia-spider-golden.phone.webp': new URL('./stills/marina-foschia-spider-golden.phone.webp', import.meta.url).href,
  'race-grid-foschia-spider-day.webp': new URL('./stills/race-grid-foschia-spider-day.webp', import.meta.url).href,
  'race-grid-foschia-spider-day.phone.webp': new URL('./stills/race-grid-foschia-spider-day.phone.webp', import.meta.url).href,
  'race-grid-foschia-spider-night.webp': new URL('./stills/race-grid-foschia-spider-night.webp', import.meta.url).href,
  'race-grid-foschia-spider-night.phone.webp': new URL('./stills/race-grid-foschia-spider-night.phone.webp', import.meta.url).href,
  'race-grid-foschia-spider-golden.webp': new URL('./stills/race-grid-foschia-spider-golden.webp', import.meta.url).href,
  'race-grid-foschia-spider-golden.phone.webp': new URL('./stills/race-grid-foschia-spider-golden.phone.webp', import.meta.url).href,
};

const params = new URLSearchParams(globalThis.location?.search ?? '');
let storage = null;
try { storage = globalThis.localStorage ?? null; } catch { storage = null; }
/** { id, chosen, race } or null. The opening race is another one each time (sticky/opening-starts.mjs). */
export const startPick = pickStart(params, () => openingStartFor(params, { storage, automated: Boolean(globalThis.navigator?.webdriver) }));

const doc = globalThis.document;
const view = doc?.getElementById('loading-view');
/** The address of that picture, or null: it covers a jump on the city map too (../playground/hop.js). */
export let startPicture = null;
if (view && startPick) {
  if (startPick.opening) doc.getElementById('intro')?.classList.add('grid-start');
  // (as main.js: daylight unless the page names a weather; ?weather=auto follows the city's clock)
  const weather = startingWeatherFor(params);
  // (phones take the smaller copy; the car is the one the player drives: index.html's first script picks the same
  // picture for the plain start)
  const screen = globalThis.screen;
  const still = startStill(startPick.id, weather, stillSize(Math.min(screen?.width ?? 0, screen?.height ?? 0)), playerCar(params));
  // (a start with no picture shows the menu's own dark ground: never another part of the city)
  startPicture = STILLS[still] ?? null;
  if (startPicture) { if (view.src !== startPicture) view.src = startPicture; }
  else { view.removeAttribute('src'); view.style.visibility = 'hidden'; }
  const name = startName(startPick.id, startPick.race);
  const line = doc.querySelector('.itinerary');
  if (name && line) line.textContent = name;
  view.dataset.start = startPick.id;
} else view?.removeAttribute('src');
// The picture alone while the city loads, then a fade into the game (./loading-photo.mjs; ./online.js starts it).
if (view) attachLoadingPhoto({ doc, view, off: params.get('loadingPhoto') === '0' });
