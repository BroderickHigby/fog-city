// The first page makes the graphics programs of its start while the visitor still looks at it (2026-12-25).
//
// On a first visit a Mac needs 5 to 8 s for the first draws of these programs, one after the other in its graphics process
// (air-perf/ready-made.mjs), and the loading photo waited for them. But a visitor looks at the first page for some seconds before
// Start race, and which start this visit gets is known as the page opens (menu-starts/first-start.mjs). So once the page stands,
// it gets the list of that start (0.2 MB) and begins, in the canvas that the game will draw into. When the game's code runs, it goes
// on with the canvas and the programs (main.js: takeEarly()).
// Nobody shall feel it: few programs at a time, for a picture of the page waits for those that are on their way. How many depends on the
// computer, and the page's own pictures tell it (createMenuPace).
// Where a start makes its programs in another way (Safari, phones), or where the graphics chip wants easier settings than the usual
// ones, nothing begins here. The lowest picture level has a list of its own: a laptop with Windows needs longest for these programs.

import { askFirst, keepAnswers } from '../air-perf/known-answers.mjs';
import { AT_ONCE, BESIDE, createReadyMade, EVERY_MS } from '../air-perf/ready-made.mjs';
import { findContext } from '../graphics-check/check.mjs';
import { isAnswered, isAsked } from '../menu-starts/asked.mjs';
import { lookLevelFromParams, lookSettings } from '../look/settings.js';
import { readPrograms } from './program-list.mjs';
import { gameParams, pageQuality } from './quality.js';

/**
 * While somebody looks at the start menu. most: so many programs are with the browser at once. It begins with a few. Each picture of the page that comes in time lets
 * two more out, and after a late one there are half as many: on a computer with two cores 24 at once kept the answer to a press away for seven seconds (2026-12-30).
 * ahead: so much work for the graphics process is on its way (ms): two first draws on a Mac.
 */
export function createMenuPace({ few = 8, most = 24, lateMs = 100 } = {}) {
  let last = null;
  return {
    most: few, ahead: 70,
    /** The page draws a picture now (the time that requestAnimationFrame gives). */
    picture(at) {
      if (last !== null) this.most = at - last > lateMs ? Math.max(1, this.most >> 1) : Math.min(most, this.most + 2);
      last = at;
    },
  };
}
export const LOOKING = createMenuPace();
/** From the press to its answer on the screen: the loading photo is drawn first. */
const PRESSED = { most: 0, ahead: 0 };
/** Once the press has its answer on the screen (the loading photo), while the game's code comes and runs. */
export const ANSWERED = { most: AT_ONCE, ahead: BESIDE.ahead };
/** What goes for a press that has (not) come and its answer. (menu-starts/asked.mjs) */
export const paceNow = ({ asked = isAsked, answered = isAnswered, pace = LOOKING } = {}) => (answered() ? ANSWERED : asked() ? PRESSED : pace);
/** The page is in the background: somebody looks again after (ms). */
const AWAY_MS = 500;

/** Does a page of this quality make its programs ahead of time? */
export const madeAhead = (quality) => !quality.cinema && !quality.handheld;

/**
 * Do Apple chips get the joined texts? Not yet: they are equal point by point in software, but nobody has drawn them on a real Apple chip. With them the photo at
 * the Ferry Building goes about two seconds sooner on a played M5 Max (2026-12-30). After a pair of first visits on a Mac this can become true.
 */
const ON_APPLE = false;
/** Does this chip get the pixel texts that several programs have together (./joined-pixels.mjs)? Chrome on an Apple chip is quicker with them, so nobody else
 *  would get them once ON_APPLE is true. ?joinedPrograms=1 or 0 says it for a test, on every chip. */
export function joinsTexts(gl, params, onApple = ON_APPLE) {
  const say = params.get('joinedPrograms'), info = gl.getExtension('WEBGL_debug_renderer_info');
  if (say !== null) return say === '1';
  // (?gpu= names a chip for a test: ./quality.js)
  return onApple && /Metal Renderer: Apple|^Apple M\d+( \w+)?$/.test(params.get('gpu') ?? (info && gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) ?? '');
}

/** What three.js asks a canvas for with these settings of its renderer. A canvas gives its context only once, so it has to be the same here. */
export const asThree = ({ depth = true, stencil = false, antialias = false, premultipliedAlpha = true, preserveDrawingBuffer = false, powerPreference = 'default', failIfMajorPerformanceCaveat = false }) =>
  ({ alpha: true, depth, stencil, antialias, premultipliedAlpha, preserveDrawingBuffer, powerPreference, failIfMajorPerformanceCaveat });

/** One for the page (below); the tests make their own. */
export function createEarly() {
  let its = null, over = false;
  /** Nobody goes on with it: the browser gets the canvas and its programs back. */
  const letGo = () => { its?.gl.getExtension('WEBGL_lose_context')?.loseContext(); its = null; delete globalThis.__fcMaking; };
  /** The visitor goes on to another page. The browser may keep this one for its Back button. */
  const leaves = () => { if (its) letGo(); };
  return {
    /** menu-starts/grid.js, once the first page stands. Resolves to true when it has begun. answered(): the visitor has pressed and sees the loading photo (menu-starts/asked.mjs).
     *  atLow(): asks for the list of the lowest picture level. Only here the page knows its level. */
    async begin({ list, atLow = () => null, quality = pageQuality, params = gameParams(), page = globalThis, doc = document, asked = isAsked, answered = isAnswered, pace = LOOKING, frame = (run) => requestAnimationFrame(run), makeCanvas = () => doc.createElement('canvas'), find = findContext, later = setTimeout, now = () => performance.now() }) {
      if (over || its || !madeAhead(quality) || params.get('programList') === '0') return false;
      const low = quality.level === 'low', programs = await (low ? atLow() : list);
      if (!programs || over) return false;
      const at = Math.round(now()), graphics = find(makeCanvas, undefined, { shadows: !low });
      if (!graphics.ok || graphics.step > 0 || graphics.manualShadows) return false;
      const canvas = makeCanvas(), gl = canvas.getContext('webgl2', asThree({ ...graphics.attributes, antialias: graphics.attributes.antialias && !low })); // (main.js: the same settings)
      canvas.style.display = 'block'; // (as three.js does with its own)
      if (!gl || !askFirst(gl)) return false;
      keepAnswers(gl);
      const plain = () => { gl.disable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ZERO); gl.blendEquation(gl.FUNC_ADD); gl.colorMask(true, true, true, true); };
      const stats = {}, maker = createReadyMade({ gl, msaa: lookSettings(lookLevelFromParams(params)).msaa, photo: programs.photo, programs: readPrograms(programs, joinsTexts(gl, params)), stats, now, putBack: plain });
      Object.assign(stats, { at });
      its = { canvas, graphics, maker, stats, gl, level: quality.level };
      page.addEventListener?.('pagehide', leaves, { once: true });
      globalThis.__fcMaking = () => maker.secondsLeft; // (the loading bar asks: ./bar.js)
      const mine = its;
      // (for the game too, which goes on with these programs behind the menu)
      frame(function look(time) { if (answered() || gl.isContextLost() || !maker.left) return; pace.picture(time); frame(look); });
      (function turn() {
        if (its !== mine || gl.isContextLost() || !maker.left) return;
        if (!doc.hidden) maker.step(paceNow({ asked, answered, pace }));
        later(turn, doc.hidden ? AWAY_MS : EVERY_MS);
      })();
      return true;
    },
    /** main.js, before it makes its renderer: { canvas, graphics (findContext's answer), maker, stats } to go on with, or null. The first page begins
     *  nothing more. (Another tab may have changed the level since: the settings of the canvas are then not the game's.) */
    take(quality = pageQuality) {
      over = true;
      if (!its || its.gl.isContextLost() || its.level !== quality.level) { letGo(); return null; }
      const has = its;
      its = null;
      return has;
    },
  };
}
const { begin, take } = createEarly();
export { begin as beginEarly, take as takeEarly };
