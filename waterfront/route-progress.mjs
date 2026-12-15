// Where the cab is along its route, frame by frame, when the route comes past the same street twice.
// A route can go round a block or a loop and come back over a place it passed before (the guided cab in the
// Presidio from Lincoln Boulevard: the fare's route passes x -6913, z 111 at 770 m and again at 1540 m).
// The nearest point of the whole route is then the first pass, so the progress jumped back 770 m when the cab
// came round, the guided driver drove the loop again, and the fare ran out of time and paid $0 (playthrough
// bots, ride-lincoln-boulevard, Dec 13 and 14). Here the progress stays on the pass the cab is on: the nearest
// point near the last progress, unless the cab is clearly somewhere else (a reset, a new route).
// Pure: no three.js, no DOM.
import { projectOnPath } from '../src/sim/roads.ts';

/** How far back and ahead of the last progress (m) the cab can have gone in one frame, with room to spare. */
export const TRACK_BACK_M = 25, TRACK_AHEAD_M = 60;
/** The windowed point is kept while it is at most this much (m) farther from the cab than the nearest one. */
export const TRACK_SLACK_M = 4;

/**
 * The cab's place on a path (src/sim/roads.ts makePath: { xs, zs, cum }) as projectOnPath gives it,
 * { s, d, dist }, taken near `prevS` (the last frame's s) when that is a fair answer.
 */
export function trackOnPath(path, x, z, prevS) {
  const all = projectOnPath(path, x, z);
  if (!Number.isFinite(prevS) || path.xs.length < 2) return all;
  let best = null;
  for (let i = 0; i + 1 < path.xs.length; i++) {
    if (path.cum[i + 1] < prevS - TRACK_BACK_M) continue;
    if (path.cum[i] > prevS + TRACK_AHEAD_M) break;
    const ax = path.xs[i], az = path.zs[i], ex = path.xs[i + 1] - ax, ez = path.zs[i + 1] - az;
    const l2 = ex * ex + ez * ez;
    const t = l2 > 0 ? Math.min(1, Math.max(0, ((x - ax) * ex + (z - az) * ez) / l2)) : 0;
    const px = ax + ex * t, pz = az + ez * t, dist = Math.hypot(x - px, z - pz);
    if (!best || dist < best.dist) {
      const l = Math.sqrt(l2);
      best = { s: path.cum[i] + t * l, d: l > 0 ? ((x - px) * -ez + (z - pz) * ex) / l : 0, dist };
    }
  }
  return best && best.dist <= all.dist + TRACK_SLACK_M ? best : all;
}

/** A route's (route.mjs makeRoute) progress for the cab: trackOnPath on its path, or its own nearest(). */
export function trackRoute(route, x, z, prevS) {
  return route?.path?.cum ? trackOnPath(route.path, x, z, prevS) : route.nearest(x, z);
}
