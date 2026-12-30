// The pictures behind the loading photo wait for the graphics chip (2026-12-30).
//
// In play the browser holds the page back when the graphics chip needs longer for a picture than the page. A canvas that the photo covers is not
// shown, so there the browser waits for nothing: on a slow chip the pictures pile up in the graphics process. The next question of the page to that
// process waits for all of them, and with the page the start menu does. (A phone's page in Golden Gate Park on a computer without a chip, 2 s a
// picture and four a second: the page stood still for 74 s in one go.)
//
// So a marker (a fence) goes behind each of these pictures, and main.js sends the next one only when the chip is not late. The same while the cover of
// a jump or the open city map lies over the whole game (main.js canvasCovered). It has nothing to do with the pace of new programs
// (first-draw-pace.mjs), which needs a shader gate: a browser without a graphics chip has none.
import { markersOf } from './first-draw-pace.mjs';

/** The pictures on their way need longer than this (ms): the chip is late. (Longer than the programs of one picture may take, PHOTO_COST_MS. With those
 *  of the list beside them, ready-made.mjs, a quick chip can be late too: then the next picture would only stand in the line behind them.) */
export const LATE_MS = 600;

/** The rule without a graphics context. fence() returns a marker, passed(marker) says whether it is behind us. */
export function createPictureLine({ fence, passed, drop = () => {}, now = () => performance.now() }) {
  const way = []; // { mark, at }, the oldest first
  let each = 0, passedAt = -Infinity; // (each: ms that a picture takes the chip, 0 while nobody knows. passedAt: the last one was done)
  function look() {
    const from = way[0]?.at, t = now();
    let done = 0;
    while (way.length && passed(way[0].mark)) { drop(way.shift().mark); done++; }
    if (!done) return;
    // (one that went out behind another one took the time since that was done. One that found none on the way stood behind the programs of the
    // list, maybe: it took this long at most, and that alone makes no chip a slow one)
    const took = (t - Math.max(from, passedAt)) / done;
    each = from < passedAt ? took : Math.min(each, took);
    passedAt = t;
  }
  return {
    /** A picture went out. */
    sent() { way.push({ mark: fence(), at: now() }); },
    /** Would another one only wait in the line? */
    late() { look(); return way.length > 0 && (way.length * each > LATE_MS || now() - way[0].at > LATE_MS); },
    /** The canvas is seen again: the browser holds the page back by itself now, and what is on its way says nothing about the next time. */
    clear() { while (way.length) drop(way.pop().mark); each = 0; passedAt = -Infinity; },
  };
}

/** On a real context. Not in Safari's engine, where asking for a marker stops the page as well (first-draw-pace.mjs). */
export function installPictureLine(gl, { safari = globalThis.navigator?.vendor?.startsWith('Apple') === true, now } = {}) {
  return safari || typeof gl?.fenceSync !== 'function' ? null : createPictureLine({ ...markersOf(gl), now });
}
