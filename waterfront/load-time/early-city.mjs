// The first page makes the map of the city ready while the visitor still looks at it (2026-12-29).
//
// Nothing of the city can be built before its map is there (../world.mjs loadWorld): 2 s of work in one go on an M5 Max. So on a computer the
// first page asks for the game's code and the street packs as soon as it stands (menu-starts/grid.js) and makes the map a few milliseconds at a
// time, in the pauses that the browser has: a press still answers at once. Then the game's code runs (./early-game.mjs) and goes on with it
// (main.js: takeEarlyCity()). On a phone and on a slow line the game makes it itself, in pieces too while nobody has pressed (ownMap).
import { gameParams, pageQuality } from './quality.js';
import { isSteps, runSteps } from '../air-perf/steps.mjs';
import { isAnswered } from '../menu-starts/asked.mjs';

/** One piece of the work at the most (ms): while somebody looks at the page, and from the press on, beside the game's code. */
export const LOOKING_MS = 20, PRESSED_MS = 40;
/** The browser is asked for a pause; it gives one after this long at the latest (ms). */
const PAUSE_MS = 100;

/** A computer, on a line that is neither slow nor counted. */
export const mayAhead = ({ quality = pageQuality, line = navigator.connection, coarse = matchMedia('(pointer: coarse)').matches } = {}) =>
  !quality.handheld && !coarse && !line?.saveData && !/2g|3g/.test(line?.effectiveType ?? '');

/** turn(ms that are free), when the page has nothing to do. */
export const idlePause = globalThis.requestIdleCallback
  ? (turn) => requestIdleCallback((idle) => turn(idle.timeRemaining()), { timeout: PAUSE_MS })
  : (turn) => setTimeout(turn, 4, LOOKING_MS / 2); // (Safari)
/** How the steps of a long build run beside the page (air-perf/steps.mjs): steps -> the promise of what they return. spent(ms): each piece. */
export function createPace({ pressed, hidden = () => Boolean(globalThis.document?.hidden), spent = () => {}, now = () => performance.now(), idle = idlePause, soon = (turn) => setTimeout(turn, 0) }) {
  return (steps) => (!isSteps(steps) ? steps : new Promise((resolve, reject) => {
    const next = () => (pressed() ? soon : idle)(turn);
    function turn(free = LOOKING_MS) {
      // (pressed, and then another tab in front: a timer comes there once a second, and nobody sees this page. The rest in one piece)
      const from = now(), until = from + (!pressed() ? Math.min(free, LOOKING_MS) : hidden() ? Infinity : PRESSED_MS);
      let step;
      try { do step = steps.next(); while (!step.done && now() < until); } catch (error) { reject(error); return; }
      spent(now() - from);
      if (step.done) resolve(step.value); else next();
    }
    next();
  }));
}

/** The game's code comes now and the browser reads it beside the page. It runs at the press (menu-starts/online.js). */
function askForCode(doc) {
  for (const tag of doc.getElementById('play-assets').content.querySelectorAll('script[src], link[rel="modulepreload"]')) {
    doc.head.append(Object.assign(doc.createElement('link'), { rel: 'modulepreload', crossOrigin: '', href: tag.getAttribute('src') ?? tag.getAttribute('href') }));
  }
}

/** The loading bar asks how far it is (./bar.js). (Made here, so that it holds nothing else of what the first page had: it stays for the whole drive.) */
const tells = (mine) => () => ({ seconds: mine.seconds, ready: mine.ready, near: mine.near });

/**
 * main.js, where the first page has not begun with the map: { pace: how its steps run, done(): it is made }. While nobody has pressed it comes in
 * pieces too, and the loading bar can ask how far it is: in one go it held the menu of a phone for seconds. In one go once a press has its answer.
 */
export function ownMap({ near = false, pressed = isAnswered, ...how } = {}) {
  if (pressed()) return { pace: undefined, done() {} };
  const mine = { seconds: 0, ready: false, near };
  globalThis.__fcMap = tells(mine);
  return { pace: createPace({ pressed, spent: (ms) => { mine.seconds += ms / 1000; }, ...how }), done() { mine.ready = true; } };
}

/** One for the page (below); the tests make their own. */
export function createEarlyCity() {
  let its = null, over = false;
  /** Nobody goes on with this map, which is 130 MB and more: the game makes its own, from the same packs. */
  function letGo() {
    const { page, extras } = its;
    its = null;
    page.__fcOpeningExtras = () => extras;
    delete globalThis.__fcMap;
  }
  /** The visitor goes on to another page. The browser may keep this one for its Back button. */
  const leaves = () => { if (its) letGo(); };
  return {
    /** The first page, once it stands (menu-starts/grid.js). True when it has begun. pressed(): the visitor wants the game (menu-starts/online.js).
     *  next(): the map is ready, or it could not be made, and nobody has pressed yet. */
    begin({ next = () => {}, doc = document, page = window, params = gameParams(), quality = pageQuality, pressed = () => !doc.getElementById('play-assets'), may = mayAhead,
      code = askForCode, load = () => import('./start-world.mjs'), pace = createPace } = {}) {
      if (its || over || pressed() || !may()) return false;
      page.__fcAskPacks?.();
      const openingPack = page.__fcOpeningPack, extras = page.__fcOpeningExtras?.();
      if (!openingPack || !extras) return false; // (a browser that cannot open the packs: the game reads the plain files)
      delete page.__fcOpeningExtras;
      code(doc);
      // run: how the rest of the city is made ready while the game runs, which the game says as it takes over
      const mine = its = { page, extras, run: runSteps, seconds: 0, ready: false, near: false, world: null, low: quality.level === 'low' };
      page.addEventListener?.('pagehide', leaves, { once: true });
      const spent = (ms) => { mine.seconds += ms / 1000; };
      mine.world = Promise.resolve(load()).then(({ openWorld, nearFirst }) => {
        mine.near = Boolean(nearFirst?.(extras, params));
        return openWorld({ openingPack, extras, params, run: (steps) => mine.run(steps), pace: pace({ pressed, spent }) });
      });
      const goOn = () => { if (!over && !pressed()) next(); }; // (also in a page that was left and is back, which let this map go: the game makes its own)
      mine.world.then(() => { mine.ready = true; goOn(); }, () => { delete globalThis.__fcMap; goOn(); }); // (the game makes its own then: main.js)
      globalThis.__fcMap = tells(mine);
      return true;
    },
    /** main.js, as it begins: { extras, world (the promise of loadWorld), run, seconds, ready } to go on with, or null. The first page begins
     *  nothing more. (Low has no forest in the Presidio, presidio/forest.mjs: a map for another level is not the game's.) */
    take(quality = pageQuality) {
      over = true;
      if (its && its.low !== (quality.level === 'low')) letGo();
      const has = its;
      its = null;
      return has;
    },
  };
}
const { begin, take } = createEarlyCity();
export { begin as beginEarlyCity, take as takeEarlyCity };
