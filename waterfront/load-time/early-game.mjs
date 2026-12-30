// The game's own code runs behind the start menu while nobody has pressed yet (2026-12-29, behind every menu since #744).
//
// The first page makes the graphics programs of its start (./early-programs.mjs) and the map of the city (./early-city.mjs). Then the game's code
// runs (menu-starts/online.js begin, main.js start()) and draws the city behind the photo of the start, which stands behind the menu until the
// city is complete (menu-starts/loading-photo.mjs, curtain.mjs).
//
// Between two parts of the start stands a rest: until the press the next part begins in a pause that the browser has, so that the menu answers
// at once. When the press has its answer on the screen, and on a page that asks for the game as it opens, a rest is nothing.
import { isSteps } from '../air-perf/steps.mjs';
import { isAnswered, isAsked, whenAnswered, whenAsked } from '../menu-starts/asked.mjs';
import { idlePause } from './early-city.mjs';

/** What the game's parts add to the start menu (a button) is not seen before the press: the page looks as it did, and nothing moves under the pointer. */
export function hideAdded(page, { when = whenAsked, Watch = globalThis.MutationObserver } = {}) {
  const own = new Set(page.querySelectorAll('*')), added = new Set();
  const hide = (list) => { for (const { addedNodes } of list) for (const node of addedNodes) if (node.nodeType === 1 && !own.has(node)) { added.add(node); node.setAttribute('data-behind', ''); } }; // (style.css)
  const watch = new Watch(hide);
  watch.observe(page, { childList: true, subtree: true });
  when(() => { hide(watch.takeRecords()); watch.disconnect(); for (const node of added) node.removeAttribute('data-behind'); });
}

/** Nobody has pressed yet. begin(): the game's code runs (menu-starts/online.js). True when it has begun. */
export function beginEarlyGame(begin, { asked = isAsked, locks = globalThis.navigator?.locks, when = whenAsked, page = globalThis.document?.getElementById('intro') } = {}) {
  if (asked()) return false; // (the press was quicker)
  // Somebody who goes on to another page and has not played: the browser keeps this page for its Back button, with a city of 1 GB, but not
  // one that holds a lock.
  Promise.resolve(locks?.request('fog-city-first-page', { mode: 'shared' }, () => new Promise((free) => when(free)))).catch(() => { /* (refused: it is kept) */ });
  if (page) hideAdded(page, { when });
  begin();
  return true;
}

/** Parts of the start that took less than this together (ms) need no rest between them. */
export const PART_MS = 8;
/** () -> what the start waits for between two parts (await rest()): a promise on the first page, else nothing. */
export function createRest({ asked = isAsked, answered = isAnswered, whenShown = whenAnswered, now = () => performance.now(), idle = idlePause } = {}) {
  let from = now();
  const answer = () => (asked() && !answered() ? new Promise(whenShown) : undefined);
  return () => {
    globalThis.__fcRests = (globalThis.__fcRests ?? 0) + 1; // (the start goes on: ./stands-still.mjs)
    if (asked()) return answer();
    return now() - from < PART_MS ? undefined : new Promise((go) => { idle(go); }).then(() => { from = now(); return answer(); });
  };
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
