// The way of the first half minute (2026-12-25).
//
// The owner wants no stop and nothing that comes late in the first 30 seconds of a drive. The poster in front of the game waits
// for the street round the grid (450 m) and for what the first picture shows. A race leaves that street after ten seconds, and
// in the next twenty the graphics chip met 90 to 140 programs for the first time, some 50 ms each on a first visit. So the
// start says which way the race goes, and what stands along it has its turn before all the rest of the city:
//   - the files of its trees, lamps, benches, shops and landmarks (../load-time/near-first.mjs, ../city.js lookAlong);
//   - its graphics programs and pictures: each thing is drawn once out of view (look-around.js, shader-gate.js soonOut).
// That time is the three seconds in which the race counts, right after the poster: the player stands and sees a still street, so
// a frame may take a little longer than in a drive. Behind the poster it would keep him waiting for it (4 s on a second visit).
// Only on a first visit it begins behind the poster, beside the graphics programs that this waits for in any case (until MADE_BY_MS).
// (Not on a slow line: wayBehindPoster.)
//   phase.way    the points of that way, one every STEP_M, or null: nobody knows it (free driving, a walk)
//   phase.ahead  true from the moment the poster goes (on a first visit earlier) until all of it is ready, AHEAD_MS at most (main.js)
//   phase.soon   what every drive shows for the first time in its first minute, and nobody sees yet: the flame of the boost,
//                the sparks of a bump, the clothes of people round the corner (soonDrawn)
import { phase } from './ready.js';

/** Metres of the way: what the fastest cars of a race drive in 30 s, the count-in with them. */
export const WAY_M = 900;
/** Between two points: a thing that is drawn from 30 m on only (a full bench) is near one of them. */
export const STEP_M = 25;
/** So far to each side of it things count. */
export const BESIDE_M = 160;
/** The way has the first turn this long after the poster at most: the count, and the first hundred meters of the race. */
export const AHEAD_MS = 7000;
/** On a first visit all programs are new: some 300 with those of the way, up to 30 a second. Once everything else that the poster waits for is
 *  there, it stays for them until so long after the start was asked for (ms): with some seconds on the first page before, that is enough
 *  for all of them (load-time/early-programs.mjs). */
export const MADE_BY_MS = 9000;
/** For the programs that the first 15 s after the poster show it stays up to so long after it (ms): each of them would be a stop there. */
export const SEEN_SOON_MS = 17000;
/** Has the way its turn behind the poster? While the start is young, and never on a slow line: there its files come after the poster
 *  (../load-time/near-first.mjs lets), and to wait for them behind it would be nine seconds for nothing. */
export const wayBehindPoster = ({ now, asked, slow = false }) => !slow && now < asked + MADE_BY_MS;
/** Does the poster stay for programs that are still made? now, asked: ms of the page's life. awaited: those of the first 15 s that are left,
 *  left: all of the start's list. ahead: what stands along the way has its turn. */
export const staysForPrograms = ({ now, asked, awaited, left, ahead = false }) => (awaited > 0 && now < asked + SEEN_SOON_MS) || ((ahead || left > 0) && now < asked + MADE_BY_MS);

/** The points of `route` (race/course.mjs: at(s, offset)) from `s` on: [{ x, z, heading }]. */
export function wayOf(route, s, metres = WAY_M, step = STEP_M) {
  const out = [];
  for (let m = 0; m <= metres; m += step) {
    const p = route.at(s + m, 0);
    if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.z)) break;
    out.push({ x: p.x, z: p.z, heading: p.heading });
  }
  return out.length > 1 ? out : null;
}

/** Metres from this place to the nearest point of the way; Infinity without one. */
export function toWay(x, z, way = phase.way) {
  let best = Infinity;
  for (const p of way ?? []) best = Math.min(best, (p.x - x) ** 2 + (p.z - z) ** 2);
  return Math.sqrt(best);
}

/** For the uses of a file (load-time/used-at.mjs { p: [[x, z], ...] }): metres to the way, looked up once for each way. */
export function createWayDistance(wayNow = () => phase.way) {
  let known = new WeakMap(), of = null;
  return (use) => {
    const way = wayNow();
    if (!way || !use?.p?.length) return Infinity;
    if (way !== of) { of = way; known = new WeakMap(); }
    let d = known.get(use);
    if (d === undefined) { d = Infinity; for (const [x, z] of use.p) d = Math.min(d, toWay(x, z, way)); known.set(use, d); }
    return d;
  };
}

/**
 * These things are drawn soon, though nobody sees them yet: their graphics programs are made while the race counts
 * (shader-gate.js). `roots`: meshes, points, sprites or groups of them, in the scene or not, shown or hidden.
 */
export function soonDrawn(...roots) {
  const soon = (phase.soon ??= new Set());
  for (const root of roots) root?.traverse((o) => { if (o.material && o.geometry) soon.add(o); });
}
