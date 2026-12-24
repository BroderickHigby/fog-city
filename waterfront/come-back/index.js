// The game's side of ./keep.mjs: main.js keeps the place of the running game with it. The start menu's side is
// `comeBackMenu`, which menu-starts/index.js calls as the page opens.
import { COME_BACK, createKeeper } from './keep.mjs';
import { comeBack, startFresh, store } from './arrive.js';

export { comeBack };

/** The line under the title: where the taxi waits. */
export const comeBackLine = (kept) => 'Where you left off' + (kept?.street ? ' · ' + kept.street : '');
/** The menu's first button on a page that goes on. */
export const GO_ON = 'Go on';

/** The menu of a page that goes on: "Go on" first, and the usual start under it (menu-clean/model.mjs places them). */
export function comeBackMenu(kept = comeBack, doc = globalThis.document) {
  const drive = kept && doc?.getElementById('drive');
  if (!drive) return;
  drive.textContent = GO_ON;
  const line = doc.querySelector('.itinerary');
  if (line) line.textContent = comeBackLine(kept);
  const fresh = doc.createElement('button');
  fresh.id = 'come-back-fresh';
  fresh.type = 'button';
  fresh.textContent = 'Start at the Ferry Building';
  fresh.onclick = startFresh;
  drive.after(fresh);
}

const keeper = createKeeper(store, { tries: comeBack?.tries ?? 0 });

/**
 * From now on keep what `read()` gives (keep.mjs placeOf with the weather, the street and the loop's own object;
 * null: nothing to keep now): every few seconds and as the page is hidden, until the page is left.
 */
export function keepPlace(read) {
  const keep = () => {
    try { const place = read(); if (place) keeper.keep(place); } catch (error) { console.warn('The place could not be kept', error); }
  };
  const beat = setInterval(keep, COME_BACK.beatMs);
  document.addEventListener('visibilitychange', () => { if (document.hidden) keep(); });
  addEventListener('pagehide', () => keeper.leave());
  addEventListener('pageshow', (event) => { if (event.persisted) keeper.again(); });
  return { keep, stop: () => clearInterval(beat) };
}

/** The game itself loads the page again (it stopped, or the player chose another picture quality): the place stays. */
export const holdPlace = () => keeper.hold();
// (load-time/quality.js loads long before the game and is tested without a page: it asks for this by name)
if (typeof window !== 'undefined') window.__fcComeBack = Object.freeze({ hold: holdPlace, info: () => ({ from: comeBack, ...keeper.info() }) });
