// The part of a sidewalk between the raised strip and the houses.
//
// The strip (curbs.mjs) stands 0.385 m above the drawn ground, and the houses stand on that ground. The strip
// ended in a short ramp 0.9 m long, so on foot every sidewalk looked like a dike with a ditch before the doors.
// Here the paving runs on from the strip to the foot of the wall behind it, one even plane with the strip's own
// concrete and joints. Where no wall stands near (a park, a plaza, a median) the short ramp stays.
//
// The same planes carry the walker's shoes (`height`). Tires keep the strip's own contact.
import { circleBlocked, meshGroundHeight } from '../../src/sim/world.ts';
import { CURB_HEIGHT } from '../curbs.mjs';
import { BANK_M } from './forecourt.mjs';

/** The paving looks this far behind the strip for a wall, meters; probe spacing. */
export const REACH_M = 6, PROBE_M = 0.25;
const CELL = 8;

/** The back of one end of a strip: { m: its run, y: the height of its far edge, wall }. */
export function backOf(world, p) {
  const l = Math.hypot(p.nx, p.nz) || 1, nx = p.nx / l, nz = p.nz / l, x = p.x + p.nx * p.width, z = p.z + p.nz * p.width;
  let m = BANK_M, wall = false;
  for (let d = PROBE_M; d <= REACH_M; d += PROBE_M) if (circleBlocked(world, x + nx * d, z + nz * d, 0.05)) { m = d; wall = true; break; }
  // (without a wall its edge goes just under the ground, so that no lip shows)
  return { m, y: meshGroundHeight(world, x + nx * m, z + nz * m) - (wall ? 0 : 0.01), wall };
}

/** Backs for drawn segments. `add(segments)` returns a handle for `remove`; `height(x, z)` is the paving there or null. */
export function createSidewalkBacks(world) {
  const cells = new Map(), key = (i, j) => i + ',' + j;
  let count = 0;
  function add(segments) {
    const ends = new Map(), handle = { keys: new Set(), items: new Set() };
    const at = (p) => {
      const k = p.x + ',' + p.z + ',' + p.nx;
      if (!ends.has(k)) ends.set(k, backOf(world, p));
      return ends.get(k);
    };
    const backs = segments.map((seg) => {
      const a = at(seg.a), b = at(seg.b), item = { seg, a, b };
      const reach = Math.max(a.m, b.m) + seg.width, box = [seg.a, seg.b].flatMap((p) => [[p.x, p.z], [p.x + p.nx * reach, p.z + p.nz * reach]]);
      const xs = box.map((p) => p[0]), zs = box.map((p) => p[1]);
      for (let i = Math.floor(Math.min(...xs) / CELL); i <= Math.floor(Math.max(...xs) / CELL); i++)
        for (let j = Math.floor(Math.min(...zs) / CELL); j <= Math.floor(Math.max(...zs) / CELL); j++) {
          const k = key(i, j), bin = cells.get(k);
          if (bin) bin.push(item); else cells.set(k, [item]);
          handle.keys.add(k);
        }
      handle.items.add(item);
      count++;
      return item;
    });
    return { backs, handle };
  }
  function remove(handle) {
    for (const k of handle.keys) {
      const rest = cells.get(k)?.filter((item) => !handle.items.has(item));
      if (rest?.length) cells.set(k, rest); else cells.delete(k);
    }
    count -= handle.items.size;
  }
  function height(x, z) {
    let best = null;
    for (const { seg, a, b } of cells.get(key(Math.floor(x / CELL), Math.floor(z / CELL))) ?? []) {
      if (seg.drop) continue;
      const t = ((x - seg.a.x) * seg.dx + (z - seg.a.z) * seg.dz) / (seg.len * seg.len);
      if (t < 0 || t > 1) continue;
      const nx = seg.a.nx + (seg.b.nx - seg.a.nx) * t, nz = seg.a.nz + (seg.b.nz - seg.a.nz) * t;
      const out = (x - seg.a.x - seg.dx * t) * nx + (z - seg.a.z - seg.dz * t) * nz - seg.width, m = a.m + (b.m - a.m) * t;
      if (out < 0 || out > m) continue;
      const top = seg.a.outerY + (seg.b.outerY - seg.a.outerY) * t + CURB_HEIGHT, y = top + (a.y + (b.y - a.y) * t - top) * out / m;
      if (best === null || y > best) best = y;
    }
    return best;
  }
  return { add, remove, height, get count() { return count; } };
}
