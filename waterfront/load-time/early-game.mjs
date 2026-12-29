// The first page begins the game itself while the visitor still looks at it (2026-12-29).
//
// It makes the graphics programs of its start (./early-programs.mjs) and the map of the city (./early-city.mjs) already. After that the page's
// own thread decided how long the loading photo stood: on an M5 Max 2 s to build the street and 3 s for the pictures behind the photo, all of
// it after the press, while the same thread had nothing to do on the first page. So when the map is ready there, the game's code runs too
// (menu-starts/online.js begin, main.js start()), up to its first picture, which waits for the press (menu-starts/asked.mjs).
//
// Between two parts of the start stands a rest: on the first page the next part begins in a pause that the browser has, so that a press is
// answered at once. From the press on, and on a page that asks for the game as it opens, a rest is nothing.
// Only where the first page makes the map, and on a computer with enough memory: the street takes about 1 GB, and perhaps nobody presses.
import { isSteps } from '../air-perf/steps.mjs';
import { isAsked, whenAsked } from '../menu-starts/asked.mjs';
import { idlePause } from './early-city.mjs';

/** GB that the computer has at least. (The browser tells 8 for all that is more; where it tells nothing, the computer has it.) */
export const LEAST_GB = 8;
export const mayBeginGame = ({ gb = navigator.deviceMemory ?? LEAST_GB } = {}) => gb >= LEAST_GB;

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
