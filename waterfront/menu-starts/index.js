// The page side of ./pick.mjs: runs as the page opens (waterfront/index.html, before main.js), picks the start,
// puts that street's picture behind the menu and names it there. main.js imports `startPick` and starts the game
// at the same place.
import { pickStart, startName, startStill } from './pick.mjs';
import { playerCar } from '../player-car.mjs';
import { startingWeatherFor } from '../art/presets.js';
import '../load-time/bar.js'; // (the loading bar starts with the page, before the game module is in)

// (each named in full, so the build finds and ships them)
const STILLS = {
  'marina-day.webp': new URL('./stills/marina-day.webp', import.meta.url).href,
  'marina-night.webp': new URL('./stills/marina-night.webp', import.meta.url).href,
  'race-grid-day.webp': new URL('./stills/race-grid-day.webp', import.meta.url).href,
  'race-grid-night.webp': new URL('./stills/race-grid-night.webp', import.meta.url).href,
  'marina-foschia-spider-day.webp': new URL('./stills/marina-foschia-spider-day.webp', import.meta.url).href,
  'marina-foschia-spider-night.webp': new URL('./stills/marina-foschia-spider-night.webp', import.meta.url).href,
  'race-grid-foschia-spider-day.webp': new URL('./stills/race-grid-foschia-spider-day.webp', import.meta.url).href,
  'race-grid-foschia-spider-night.webp': new URL('./stills/race-grid-foschia-spider-night.webp', import.meta.url).href,
};

const params = new URLSearchParams(globalThis.location?.search ?? '');
/** { id, chosen } or null. */
export const startPick = pickStart(params);

const doc = globalThis.document;
const view = doc?.getElementById('loading-view');
if (view && startPick) {
  if (startPick.opening) doc.getElementById('intro')?.classList.add('grid-start');
  // (as main.js: daylight unless the page names a weather; ?weather=auto follows the city's clock)
  const weather = startingWeatherFor(params);
  const still = startStill(startPick.id, weather, playerCar(params));
  // (a start with no picture shows the menu's own dark ground: never another part of the city)
  if (still && STILLS[still]) view.src = STILLS[still];
  else { view.removeAttribute('src'); view.style.visibility = 'hidden'; }
  const name = startName(startPick.id);
  const line = doc.querySelector('.itinerary');
  if (name && line) line.textContent = name;
  view.dataset.start = startPick.id;
}
