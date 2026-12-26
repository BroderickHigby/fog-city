// The page side of ./pick.mjs: runs as the page opens (waterfront/index.html, before main.js), picks the start,
// puts the poster on the loading screen and names the start in the menu. main.js imports `startPick` and starts the game
// at the same place.
import { pickStart, posterSize, startName } from './pick.mjs';
import { attachLoadingPhoto } from './loading-photo.mjs';
import { openingStartFor } from '../sticky/opening-starts.mjs';
import '../load-time/bar.js'; // (the loading bar starts with the page, before the game module is in)

// (each named in full, so the build finds and ships it)
const POSTER = {
  wide: new URL('./poster.webp', import.meta.url).href,
  phone: new URL('./poster.phone.webp', import.meta.url).href,
};
/** The opening races with a photo of their own place; every other start has the Ferry Building's. */
const POSTERS = {
  'golden-gate': { wide: new URL('./posters/golden-gate.webp', import.meta.url).href, phone: new URL('./posters/golden-gate.phone.webp', import.meta.url).href },
  'divisadero': { wide: new URL('./posters/divisadero.webp', import.meta.url).href, phone: new URL('./posters/divisadero.phone.webp', import.meta.url).href },
  'golden-gate-park': { wide: new URL('./posters/golden-gate-park.webp', import.meta.url).href, phone: new URL('./posters/golden-gate-park.phone.webp', import.meta.url).href },
  'california': { wide: new URL('./posters/california.webp', import.meta.url).href, phone: new URL('./posters/california.phone.webp', import.meta.url).href },
  'market': { wide: new URL('./posters/market.webp', import.meta.url).href, phone: new URL('./posters/market.phone.webp', import.meta.url).href },
  'twin-peaks': { wide: new URL('./posters/twin-peaks.webp', import.meta.url).href, phone: new URL('./posters/twin-peaks.phone.webp', import.meta.url).href },
  'chinatown': { wide: new URL('./posters/chinatown.webp', import.meta.url).href, phone: new URL('./posters/chinatown.phone.webp', import.meta.url).href },
  'fillmore': { wide: new URL('./posters/fillmore.webp', import.meta.url).href, phone: new URL('./posters/fillmore.phone.webp', import.meta.url).href },
  'north-beach': { wide: new URL('./posters/north-beach.webp', import.meta.url).href, phone: new URL('./posters/north-beach.phone.webp', import.meta.url).href },
};

const params = new URLSearchParams(globalThis.location?.search ?? '');
let storage = null;
try { storage = globalThis.localStorage ?? null; } catch { storage = null; }
/** { id, chosen, race } or null. The opening race is another one each time (sticky/opening-starts.mjs). */
// (the built page has drawn it before the first paint, for the photo: ./first-start.mjs)
export const startPick = pickStart(params, () => globalThis.__fcStart ?? openingStartFor(params, { storage, automated: Boolean(globalThis.navigator?.webdriver) }));

const doc = globalThis.document;
const view = doc?.getElementById('loading-view');
/** The address of the poster, or null: it covers a jump on the city map too (../playground/hop.js). */
export let startPicture = null;
if (view) {
  // (phones take the smaller copy; index.html's first script has set the same one before the first paint)
  const screen = globalThis.screen, src = (POSTERS[startPick?.race] ?? POSTER)[posterSize(Math.min(screen?.width ?? 0, screen?.height ?? 0))];
  if (view.src !== src) view.src = src;
  startPicture = src;
}
if (view && startPick) {
  if (startPick.opening) doc.getElementById('intro')?.classList.add('grid-start');
  const name = startName(startPick.id, startPick.race), line = doc.querySelector('.itinerary');
  if (name && line) line.textContent = name;
  view.dataset.start = startPick.id;
}
// The poster alone while the city loads, then a fade into the game (./loading-photo.mjs; ./online.js starts it).
if (view) attachLoadingPhoto({ doc, view, off: params.get('loadingPhoto') === '0' });
