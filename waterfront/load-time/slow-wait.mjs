// How long a first visit waits on a slow computer: at the lowest picture level (./quality.js), where the start has no list of its graphics programs, in a
// browser that makes these beside the page (not Firefox: its page stands still for each of them, and this way was no nearer to the truth there). Pure, as
// ./progress.mjs is, which asks here.
//
// The wait of a quick computer is counted by its files and programs. On a slow one the page and the graphics process share all processors from the press
// to the end of the picture, so each part of the start takes its time, and what is left is the sum of the parts to come, at the pace of those that are over.
// (Counted the other way the bar ran ahead or lagged by up to 51 points of a hundred: first visits on GitHub's Windows machines, 2026-12-31.)

/**
 * Seconds of each part, up to its mark (./timings.js), on a computer with four cores and without a graphics chip; `shown` is the rest of the wait, until the
 * picture goes. (Fitted to 213 first visits at ten starts, each at its own pace; 149 of them are in progress.slow-visits.json. Measure them again after a
 * change to the start.)
 */
export const SLOW = Object.freeze({ world: 0.6, streets: 2.3, city: 1.55, built: 1.75, playable: 2.6, 'near-in': 6.7, shown: 5 });
/** That rest at each start (../sticky/opening-starts.mjs). It waits for single files and programs of what stands there, and hangs less on the pace (with its
 *  square root: from 1.2 to 3.3 times the reference Mac's time for the map it was nearly the same). */
export const REST = Object.freeze({
  ferry: 7.2, 'golden-gate': 5.6, divisadero: 4.7, 'golden-gate-park': 8, california: 5.2,
  market: 2.6, 'twin-peaks': 2.1, chinatown: 5, fillmore: 3.6, 'north-beach': 5.4,
});
/** What stands along the way of the first half minute has its turn behind the picture until so long after the press (../air-perf/first-stretch.mjs MADE_BY_MS):
 *  such a computer is hardly ever done with it before. Then some smooth pictures follow. */
export const TURN_S = 9, SMOOTH_S = 1.5;
/** From so many times the reference Mac's time for the map of the city a computer is slow in this sense: that Mac's is 0.6 to 1, the quickest of the recorded slow
 *  ones had 1.2. A quicker one goes by its files and programs. */
export const SLOW_FROM = 1.1;
const PARTS = Object.keys(SLOW);
/** The parts that tell the pace of this computer: the page's own work, from one mark to the next. */
const TELLS = ['streets', 'city', 'built', 'near-in'];
/** So many seconds of the usual pace count with them: the first parts alone say little. */
const USUAL_S = 3;
/** Those computers needed so many times as long for the map of the city as the reference Mac. */
const MAP = 2;
/** A part that takes longer than expected keeps this share of its time ahead of it. */
const FLOOR = 0.25;

/** All times are seconds since the player wanted the game (./bar.js); below 0: before that, the city loads behind the start menu. place: the start (REST). */
export function createSlowWait(place) {
  const at = new Map();
  let usual = 0; // the pace that the work on the map has shown, as a logarithm
  let turn = true; // of the way of the first half minute (way() below)
  const rest = Object.hasOwn(REST, place ?? '') ? REST[place] : SLOW.shown;
  /** How many times slower than SLOW this computer is, by the parts that are over. */
  function pace() {
    let weight = USUAL_S, sum = USUAL_S * usual, from = null;
    for (const name of PARTS) {
      const mark = at.get(name);
      if (mark === undefined) break;
      // (the near street behind the menu tells no pace: the page rests there most of the time)
      if (TELLS.includes(name) && from !== null && !(name === 'near-in' && from < 0)) { weight += SLOW[name]; sum += SLOW[name] * Math.log(Math.max(0.2, mark - from) / SLOW[name]); }
      from = mark;
    }
    return Math.exp(sum / weight);
  }
  /** The parts to come: [{ name, whole: its seconds, from: when it began }, ...]; the first is the one that is under way. */
  function toCome(nearFiles = 0) {
    const slower = pace(), parts = [];
    let from = null; // the last mark that has come by now
    for (const name of PARTS) {
      const mark = at.get(name);
      if (mark !== undefined) from = Math.max(from ?? -Infinity, name === 'playable' ? Math.max(0, mark) : mark); // (behind the menu the page does little after that one)
      else parts.push({ name, whole: Math.max(name === 'shown' ? rest * Math.sqrt(slower) : SLOW[name] * slower, name === 'near-in' ? nearFiles : 0), from: from ?? 0 });
    }
    return parts;
  }
  const left = ({ whole, from }, t) => Math.max(whole - (t - from), FLOOR * whole);
  /** Seconds from t until that way has had its turn, and those pictures. */
  const stays = (t) => (turn === false ? 0 : (typeof turn === 'number' ? turn : TURN_S) + SMOOTH_S - t);
  return {
    /** The map of the city, made before the parts began, took so many times as long as on the reference Mac (progress.mjs prepared). */
    device(times) { usual = Math.log(times / MAP); },
    mark(name, t) { if (name in SLOW && !at.has(name)) at.set(name, t); },
    /** Has the way of the first half minute its turn behind the picture? The second when that ends or was over, true: it may still come, or false: it does not (a
     *  slow line, or the browser has the programs from an earlier visit). */
    way(state) { turn = state; },
    /**
     * Seconds from t until the picture goes. `files`: what the connection makes it wait for at least: { world, city: seconds from t until the files before
     * that mark are here, near: seconds that the files of the near street take }.
     */
    eta(t, files = {}) {
      if (at.has('shown')) return 0;
      return Math.max(stays(t), toCome(files.near).reduce((all, part, i) => Math.max(all + (i ? part.whole : left(part, t)), files[part.name] ?? 0), 0));
    },
    /** Seconds from t to the next mark. */
    due(t, files = {}) {
      const [part] = toCome(files.near);
      return part ? Math.max(left(part, t), files[part.name] ?? 0, part.name === 'shown' ? stays(t) : 0) : 0;
    },
  };
}
