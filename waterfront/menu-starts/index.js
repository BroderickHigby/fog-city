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

const params = new URLSearchParams(globalThis.location?.search ?? '');
let storage = null;
try { storage = globalThis.localStorage ?? null; } catch { storage = null; }
/** { id, chosen, race } or null. The opening race is another one each time (sticky/opening-starts.mjs). */
export const startPick = pickStart(params, () => openingStartFor(params, { storage, automated: Boolean(globalThis.navigator?.webdriver) }));

const doc = globalThis.document;
const view = doc?.getElementById('loading-view');
/** The address of the poster, or null: it covers a jump on the city map too (../playground/hop.js). */
export let startPicture = null;
if (view) {
  // (phones take the smaller copy; index.html's first script has set the same one before the first paint)
  const screen = globalThis.screen, src = POSTER[posterSize(Math.min(screen?.width ?? 0, screen?.height ?? 0))];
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
