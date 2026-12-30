// Which of the city's street lamps have a post, and which are near a point. Pure data (no three.js).
//
// The lamps are night-lights/plan.mjs lampList, whose light the game drew at night with no post under it. A lamp has
// no post where one would stand in the road of another street, in a building, on a street tree, sign or signal pole, or
// beside a lamp drawn by another layer (the guided route's masts, the Marina's lanterns). It is then no obstacle either.
import { circleBlockedBand, meshGroundHeight } from '../../src/sim/world.ts';
import { propsNear } from '../../src/sim/props.ts';
import { insideAnotherRoad, sharedRoadIndex } from '../street-life/plan.mjs';
import { lampList } from '../night-lights/plan.mjs';

/** A post stands this clear of another layer's lamp (m): the lamps of the guided route are 29 m apart. */
export const FIXTURE_CLEAR_M = 14;
/** Two streets that run side by side or meet each plan their own lamps: of two this near, the first in the plan stands (m). */
export const LAMP_CLEAR_M = 10;
/** A post keeps this much clear of walls (m). */
const WALL_M = 0.3;
/** And this much from the trunk of a street tree, or a sign's or signal's pole (m). */
const PROP_M = 0.6;
/**
 * `fixtures`: [{ x, z }] lamps other layers draw. Returns { list, near(x, z, r), standing(lamp), recheck() }.
 */
export function createLampPosts({ roads, world, fixtures = [] }) {
  const list = lampList(roads), roadIndex = sharedRoadIndex(roads);
  function clear(l) {
    for (const f of fixtures) if (Math.hypot(f.x - l.x, f.z - l.z) < FIXTURE_CLEAR_M) return false;
    if (insideAnotherRoad(roadIndex, l.edge, l.x, l.z, 0)) return false;
    if (propsNear(world, l.x, l.z, 2).some((p) => Math.hypot(p.x - l.x, p.z - l.z) < p.r + PROP_M)) return false;
    const y = meshGroundHeight(world, l.x, l.z);
    if (!Number.isFinite(y) || circleBlockedBand(world, l.x, l.z, WALL_M, y + 0.3, y + 6)) return false;
    for (const n of list.around(l.x, l.z, LAMP_CLEAR_M))
      if (n < l.n && Math.hypot(list.x(n) - l.x, list.z(n) - l.z) < LAMP_CLEAR_M && standing(list.at(n))) return false;
    return true;
  }
  /** Does this lamp have a post? Worked out the first time it is asked, and kept on the lamp. */
  const standing = (l) => l.post ?? (l.post = clear(l));
  return {
    list, standing,
    /** Every lamp of the city as an object: for tests. */
    get lamps() { return list.all(); },
    near(x, z, r) {
      const out = [];
      for (const n of list.around(x, z, r)) if ((list.x(n) - x) ** 2 + (list.z(n) - z) ** 2 < r * r) { const l = list.at(n); if (standing(l)) out.push(l); }
      return out;
    },
    /** The world's buildings changed (the whole city came in after the start area): ask again. */
    recheck() { for (const l of list.made()) l.post = undefined; },
  };
}
