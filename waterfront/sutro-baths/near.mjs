import { X, Y, Z } from './site.mjs';

// From the camera, 5 m behind the player. Up to here (50 ft from the player) a person is a real body.
export const CLOSE = 20;
const AHEAD = 150, PATIENCE = 10;

/**
 * Of `list` ({ wx, wy, wz } in the baths' frame), those within `range` metres of the camera, best first, with
 * `dist` set on all. The close ones come first, then those in front of the camera, then those behind it.
 * Past the close ones, no more than `fill` in all.
 */
export function nearest(list, { position: p, matrixWorld }, range, fill = Infinity) {
  const back = matrixWorld?.elements ?? [];
  const found = [];
  let close = 0;
  for (const e of list) {
    const x = X + e.wx - p.x, y = Y + e.wy + .9 - p.y, z = Z + e.wz - p.z;
    e.dist = Math.hypot(x, y, z);
    e.rank = Infinity;
    if (e.dist > range) continue;
    if (e.dist < CLOSE) close++;
    const behind = (x * back[8] + y * back[9] + z * back[10]) > 2;
    found.push([e.dist + (e.dist < CLOSE ? 0 : behind ? 2 * range : range), e]);
  }
  return found.sort((a, b) => a[0] - b[0]).slice(0, Math.max(close, fill)).map(([, e], i) => { e.rank = i; return e; });
}

/** Loads the outfits of everyone the walker may soon stand beside, nearest first. */
export function prepare(near, list, camera) {
  if (near.ahead) near.ahead(nearest(list, camera, AHEAD));
}

/**
 * May `e`, who is not among the `real` bodies, be drawn as a simple figure? Close to the camera nobody is: they
 * stay out of sight while their body loads, unless `max` people are closer or it takes too long.
 */
export function standsIn(e, real, max, dt) {
  if (real.has(e)) { e.m.wait = 0; return false; }
  if (e.dist >= CLOSE || e.rank >= max) return true;
  e.m.wait = (e.m.wait ?? 0) + dt;
  return e.m.wait > PATIENCE;
}
