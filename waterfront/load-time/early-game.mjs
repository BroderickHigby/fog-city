// The first page begins the game itself while the visitor still looks at it (2026-12-29).
//
// It makes the graphics programs of its start (./early-programs.mjs) and the map of the city (./early-city.mjs) already. After that the page's
// own thread decided how long the loading photo stood: on an M5 Max 2 s to build the street and 3 s for the pictures behind the photo, all of
// it after the press, while the same thread had nothing to do on the first page. So when the map is ready there, the game's code runs too
// (menu-starts/online.js begin, main.js start()), up to its first picture, which waits for the press (menu-starts/asked.mjs).
//
// Between two parts of the start stands a rest: on the first page the next part begins in a pause that the browser has, so that a press is
// answered at once. From the press on, and on a page that asks for the game as it opens, a rest is nothing.
// Only where the first page makes the map, and on a computer with enough memory whose graphics chip takes the highest level: the street takes about
// 1 GB, perhaps nobody presses, and a lower level writes itself into the address as the visit begins (./quality.js).
// Not in Safari and Firefox, which do not tell their memory: there nobody has played it yet, and Safari's engine is short of memory in the whole city.
import { isSteps } from '../air-perf/steps.mjs';
import { isAsked, whenAsked } from '../menu-starts/asked.mjs';
import { idlePause } from './early-city.mjs';
import { pageQuality } from './quality.js';

/** GB that the computer has at least. (The browser tells 8 for all that is more; one that tells nothing begins at the press, as before.) */
export const LEAST_GB = 8;
/** What the game's parts add to the first page (a button of the start menu) is not seen before the press: the page looks as it did, and nothing moves under the pointer. */
export function hideAdded(page, { when = whenAsked, Watch = globalThis.MutationObserver } = {}) {
  const own = new Set(page.querySelectorAll('*')), added = new Set();
  const hide = (list) => { for (const { addedNodes } of list) for (const node of addedNodes) if (node.nodeType === 1 && !own.has(node)) { added.add(node); node.setAttribute('data-behind', ''); } }; // (style.css)
  const watch = new Watch(hide);
  watch.observe(page, { childList: true, subtree: true });
  when(() => { hide(watch.takeRecords()); watch.disconnect(); for (const node of added) node.removeAttribute('data-behind'); });
}

/** The map is ready and nobody has pressed yet. begin(): the game's code runs (menu-starts/online.js). True when it has begun. */
export function beginEarlyGame(begin, { quality = pageQuality, gb = globalThis.navigator?.deviceMemory, locks = globalThis.navigator?.locks, when = whenAsked, page = globalThis.document?.getElementById('intro') } = {}) {
  if (quality.level !== 'high' || quality.cinema || !(gb >= LEAST_GB)) return false;
  Object.freeze(quality); // (the game is built for this level)
  // Somebody who goes on to another page and has not played: the browser keeps this page for its Back button, but not one that holds a lock.
  Promise.resolve(locks?.request('fog-city-first-page', { mode: 'shared' }, () => new Promise((free) => when(free)))).catch(() => { /* (refused: it is kept) */ });
  if (page) hideAdded(page, { when });
  begin();
  return true;
}

/** Parts of the start that took less than this together (ms) need no rest between them. */
export const PART_MS = 8;
/** () -> what the start waits for between two parts (await rest()): a promise on the first page, else nothing. */
export function createRest({ asked = isAsked, now = () => performance.now(), idle = idlePause } = {}) {
  let from = now();
  return () => (asked() || now() - from < PART_MS ? undefined : new Promise((go) => { idle(go); }).then(() => { from = now(); }));
}
/** A long part that is built in steps (air-perf/steps.mjs), with the same rests between them. -> what it returns. */
export async function inPieces(steps, rest) {
  if (!isSteps(steps)) return steps;
  for (;;) {
    const { done, value } = steps.next();
    if (done) return value;
    await rest();
  }
}
/** What the first picture of the game waits for: the press, and that the page shows its answer (the loading photo). Nothing where the game is wanted. */
export const pressed = ({ asked = isAsked, when = whenAsked, frame = (go) => requestAnimationFrame(go) } = {}) => (asked() ? undefined
  : new Promise(when).then(() => new Promise((go) => { frame(() => setTimeout(go, 0)); })));
