// Which of the city's street lamps have a post, and which are near a point. Pure data (no three.js).
//
// The lamps are night-lights/plan.mjs lampPlan, whose light the game drew at night with no post under it. A lamp has
// no post where one would stand in the road of another street, in a building, on a street tree, sign or signal pole, or
// beside a lamp drawn by another layer (the guided route's masts, the Marina's lanterns). It is then no obstacle either.
import { circleBlockedBand, meshGroundHeight } from '../../src/sim/world.ts';
import { propsNear } from '../../src/sim/props.ts';
import { insideAnotherRoad, sharedRoadIndex } from '../street-life/plan.mjs';
import { lampPlan } from '../night-lights/plan.mjs';

export const POST_CELL_M = 64;
/** A post stands this clear of another layer's lamp (m): the lamps of the guided route are 29 m apart. */
export const FIXTURE_CLEAR_M = 14;
/** Two streets that run side by side or meet each plan their own lamps: of two this near, the first in the plan stands (m). */
export const LAMP_CLEAR_M = 10;
/** A post keeps this much clear of walls (m). */
const WALL_M = 0.3;
/** And this much from the trunk of a street tree, or a sign's or signal's pole (m). */
const PROP_M = 0.6;
const cellOf = (v) => Math.floor(v / POST_CELL_M);

/** Points by cell, in two number arrays: a list per cell of the city's 51,600 lamps took 4 MB more on a phone. */
function grid(points) {
  const key = (i, j) => (i + 4096) * 8192 + j + 4096, first = new Map(), next = new Int32Array(points.length);
  for (let n = points.length - 1; n >= 0; n--) {
    const k = key(cellOf(points[n].x), cellOf(points[n].z));
    next[n] = first.get(k) ?? -1;
    first.set(k, n);
  }
  return { points, next, first: (i, j) => first.get(key(i, j)) ?? -1 };
}
function* around({ points, next, first }, x, z, r) {
  for (let i = cellOf(x - r); i <= cellOf(x + r); i++) for (let j = cellOf(z - r); j <= cellOf(z + r); j++)
    for (let n = first(i, j); n >= 0; n = next[n]) yield points[n];
}

/**
 * `fixtures`: [{ x, z }] lamps other layers draw. `paved(x, z)`: true on a junction's paving, where no
 * post stands. Returns { near(x, z, r), standing(lamp), recheck() }.
 */
export function createLampPosts({ roads, world, fixtures = [], paved = () => false }) {
  const lamps = lampPlan(roads), roadIndex = sharedRoadIndex(roads);
  const cells = grid(lamps), beside = grid(fixtures);
  function clear(l) {
    for (const f of around(beside, l.x, l.z, FIXTURE_CLEAR_M)) if (Math.hypot(f.x - l.x, f.z - l.z) < FIXTURE_CLEAR_M) return false;
    // (its own street counts too: a lamp on the inside of a bend stood in the lane)
    if (insideAnotherRoad(roadIndex, -1, l.x, l.z, 0) || paved(l.x, l.z)) return false;
    if (propsNear(world, l.x, l.z, 2).some((p) => Math.hypot(p.x - l.x, p.z - l.z) < p.r + PROP_M)) return false;
    const y = meshGroundHeight(world, l.x, l.z);
    if (!Number.isFinite(y) || circleBlockedBand(world, l.x, l.z, WALL_M, y + 0.3, y + 6)) return false;
    for (const o of around(cells, l.x, l.z, LAMP_CLEAR_M))
      if (o.n < l.n && Math.hypot(o.x - l.x, o.z - l.z) < LAMP_CLEAR_M && standing(o)) return false;
    return true;
  }
  /** Does this lamp have a post? Worked out the first time it is asked, and kept on the lamp. */
  const standing = (l) => l.post ?? (l.post = clear(l));
  return {
    lamps, standing,
    near(x, z, r) {
      const out = [];
      for (const l of around(cells, x, z, r)) if ((l.x - x) ** 2 + (l.z - z) ** 2 < r * r && standing(l)) out.push(l);
      return out;
    },
    /** The world's buildings changed (the whole city came in after the start area): ask again. */
    recheck() { for (const l of lamps) l.post = undefined; },
  };
}
