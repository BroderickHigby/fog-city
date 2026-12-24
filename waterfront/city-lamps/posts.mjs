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

/**
 * `fixtures`: [{ x, z }] lamps other layers draw. Returns { near(x, z, r), standing(lamp), recheck() }.
 */
export function createLampPosts({ roads, world, fixtures = [] }) {
  const lamps = lampPlan(roads), cells = new Map();
  for (const l of lamps) {
    const key = cellOf(l.x) + ',' + cellOf(l.z), list = cells.get(key);
    if (list) list.push(l); else cells.set(key, [l]);
  }
  const roadIndex = sharedRoadIndex(roads), edgeIndex = new Map(roads.edges.map((e, i) => [e.id, i]));
  const beside = new Map();
  for (const f of fixtures) {
    const key = cellOf(f.x) + ',' + cellOf(f.z), list = beside.get(key);
    if (list) list.push(f); else beside.set(key, [f]);
  }
  function* around(grid, x, z, r) {
    for (let i = cellOf(x - r); i <= cellOf(x + r); i++) for (let j = cellOf(z - r); j <= cellOf(z + r); j++) yield* grid.get(i + ',' + j) ?? [];
  }
  function clear(l) {
    for (const f of around(beside, l.x, l.z, FIXTURE_CLEAR_M)) if (Math.hypot(f.x - l.x, f.z - l.z) < FIXTURE_CLEAR_M) return false;
    if (insideAnotherRoad(roadIndex, edgeIndex.get(l.edge), l.x, l.z, 0)) return false;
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
