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

/** The pictures on their way need longer than this (ms): the chip is late. (Behind the new programs of one picture, first-draw-pace.mjs, or behind those
 *  of the list beside them, ready-made.mjs, a quick chip can be late too: then the next picture would only stand in the line behind them.) */
export const LATE_MS = 600;
/** Such a picture costs the page time as well, and a slow computer drew them for a large part of a start (issue 919). The page builds the city in that
 *  time, and the processor makes the graphics programs. So from one to the next it is REST times as long as one takes, REST_MOST_MS at most. Where one
 *  takes 20 ms and less that changes nothing. */
export const REST = 5, REST_MOST_MS = 1000;
/** took(ms): so long the page drew a picture. ms: so long after the beginning of the last one the next may come. */
export function createPictureRest() {
  const last = []; // (the shortest of three counts: the first picture of a place takes a quick computer long, too)
  return {
    took(ms) { last.push(ms); if (last.length > 3) last.shift(); },
    get ms() { return last.length < 3 ? 0 : Math.min(REST_MOST_MS, REST * Math.min(...last)); },
  };
}

/** The rule without a graphics context. fence() returns a marker, passed(marker) says whether it is behind us. */
export function createPictureLine({ fence, passed, drop = () => {}, now = () => performance.now() }) {
  const way = []; // { mark, at, alone }, the oldest first
  let each = 0, passedAt = -Infinity; // (each: ms that a picture takes the chip, 0 while nobody knows. passedAt: the last one was done)
  function look() {
    const from = way[0]?.at, alone = way[0]?.alone, t = now();
    let done = 0;
    while (way.length && passed(way[0].mark)) { drop(way.shift().mark); done++; }
    if (!done) return;
    // (one that went out behind another one took the time since that was done. One that found none on the way stood behind the programs of the
    // list, maybe: it took this long at most, and that alone makes no chip a slow one. Without a list it is known by that: a slow page sends them one by
    // one, and six went out in the last 0.1 s before the photo opened, 0.9 s each: the game stood still in front of the player)
    const took = (t - Math.max(from, passedAt)) / done;
    each = from < passedAt || alone ? took : Math.min(each, took);
    passedAt = t;
  }
  return {
    /** A picture went out. alone: the chip makes no programs beside the pictures, only those that they bring. */
    sent(alone = false) { way.push({ mark: fence(), at: now(), alone }); },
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
