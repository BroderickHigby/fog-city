// The part of a sidewalk between the raised strip and the houses.
//
// The strip (curbs.mjs) stands 0.385 m above the drawn ground, and the houses stand on that ground. The strip
// ended in a short ramp 0.9 m long, so on foot every sidewalk looked like a dike with a ditch before the doors.
// Here the paving runs on from the strip to the foot of the wall behind it, one even plane with the strip's own
// concrete and joints. Beside a lawn or a lot it eases down over OPEN_M. The short ramp stays on medians and
// wherever another street, or a park with its own verge, lies right behind the strip.
//
// The same planes carry the walker's shoes (`height`). Tires keep the strip's own contact.
import { circleBlocked, meshGroundHeight } from '../../src/sim/world.ts';
import { CURB_HEIGHT, MARINA_WALK_WIDTH, RAMP_DROP } from '../curbs.mjs';
import { BANK_M } from './forecourt.mjs';

/** The paving looks this far behind the strip for a wall, meters; probe spacing. */
export const REACH_M = 6, PROBE_M = 0.25;
/** Its run where nothing stands behind it, meters. */
export const OPEN_M = 2;
/** With no wall behind it the paving follows no hillside: it stays level under a bank that rises, and where the ground falls faster than this it keeps the short ramp. */
const FALL = 0.35;
const CELL = 8;

/** The back of one end of a strip: { m: its run, y: the height of its far edge, wall }. `open(x, z)`: free of streets and parks. */
export function backOf(world, p, open = () => false) {
  const l = Math.hypot(p.nx, p.nz) || 1, nx = p.nx / l, nz = p.nz / l, x = p.x + p.nx * p.width, z = p.z + p.nz * p.width;
  let m = BANK_M, wall = false;
  for (let d = PROBE_M; d <= REACH_M; d += PROBE_M) if (circleBlocked(world, x + nx * d, z + nz * d, 0.05)) { m = d; wall = true; break; }
  // (the wide Marina walk has the bike path right behind it)
  if (!wall && p.width !== MARINA_WALK_WIDTH && open(x + nx * OPEN_M, z + nz * OPEN_M)) m = OPEN_M;
  const top = p.outerY + CURB_HEIGHT, ground = (d) => meshGroundHeight(world, x + nx * d, z + nz * d);
  if (wall) return { m, y: ground(m), wall };
  if (m > BANK_M && top - ground(m) > FALL * m) m = BANK_M;
  // (its edge goes just under the ground, so that no lip shows)
  return { m, y: Math.min(top, ground(m) - 0.01), wall };
}

/** Backs for drawn segments. `add(segments)` returns a handle for `remove`; `height(x, z)` is the paving there or null. */
export function createSidewalkBacks(world, open) {
  const cells = new Map(), key = (i, j) => i + ',' + j;
  let count = 0;
  function add(segments) {
    const ends = new Map(), handle = { keys: new Set(), items: new Set() };
    const at = (p) => {
      const k = p.x + ',' + p.z + ',' + p.nx;
      if (!ends.has(k)) ends.set(k, backOf(world, p, open));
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
  /** The highest drawn paving over a point: { y, seg, out: meters from the curb line, end: where the paving ends }, or null. */
  function paving(x, z) {
    let best = null;
    for (const { seg, a, b } of cells.get(key(Math.floor(x / CELL), Math.floor(z / CELL))) ?? []) {
      if (seg.drop) continue;
      const t = ((x - seg.a.x) * seg.dx + (z - seg.a.z) * seg.dz) / (seg.len * seg.len);
      if (t < 0 || t > 1) continue;
      const mix = (p, q) => p + (q - p) * t, nx = mix(seg.a.nx, seg.b.nx), nz = mix(seg.a.nz, seg.b.nz);
      const out = (x - seg.a.x - seg.dx * t) * nx + (z - seg.a.z - seg.dz * t) * nz, m = mix(a.m, b.m), end = seg.width + m;
      if (out < 0 || out > end) continue;
      const top = mix(seg.a.outerY, seg.b.outerY) + CURB_HEIGHT;
      const y = out < seg.width ? mix(seg.a.y, seg.b.y) + CURB_HEIGHT + (top - mix(seg.a.y, seg.b.y) - CURB_HEIGHT) * out / seg.width
        : top + (mix(a.y, b.y) - top) * (out - seg.width) / m;
      if (best === null || y > best.y) best = { y, seg, out, end };
    }
    return best;
  }
  /** The paving behind the strip, for shoes (the strip itself has its own contact). */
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
  return { add, remove, height, paving, get count() { return count; } };
}

/**
 * The same paving under a thing that is planted before its sidewalk is made: (segments, x, z) => the height there, or null.
 * `segments`: drawn strips with their end ramps (neighborhood-curbs.mjs plannedStrips), whose backs also slope to the ground.
 */
export function createPlannedBacks(world, open) {
  const known = new WeakMap(), back = (p) => { if (!known.has(p)) known.set(p, backOf(world, p, open)); return known.get(p); };
  return (segments, x, z) => {
    let best = null;
    for (const seg of segments) {
      const { a, b, dx, dz, len, width } = seg, t = ((x - a.x) * dx + (z - a.z) * dz) / (len * len);
      if (t < 0 || t > 1) continue;
      const mix = (p, q) => p + (q - p) * t;
      const out = (x - a.x - dx * t) * mix(a.nx, b.nx) + (z - a.z - dz * t) * mix(a.nz, b.nz) - width;
      if (out < 0 || out > REACH_M) continue;
      const m = mix(back(a).m, back(b).m);
      if (out > m) continue;
      const top = mix(a.outerY, b.outerY) + CURB_HEIGHT + (seg.drop ? RAMP_DROP * (seg.drop === 'a' ? 1 - t : t) : 0);
      const y = top + (mix(back(a).y, back(b).y) - top) * out / m;
      if (best === null || y > best) best = y;
    }
    return best;
  };
}

/** open(x, z) for createSidewalkBacks: no roadway within a meter of the point, and not `kept` (a park that dresses its own edge). */
export function openGround(roads, kept = () => false) {
  const grid = new Map(), SIZE = 32, key = (i, j) => i * 4096 + j;
  for (const e of roads.edges) for (let i = 1; i < e.points.length; i++) {
    const [ax, az] = e.points[i - 1], [bx, bz] = e.points[i], r = (e.widthM ?? 10) / 2 + 1, item = [ax, az, bx - ax, bz - az, r * r];
    for (let cx = Math.floor((Math.min(ax, bx) - r) / SIZE); cx <= Math.floor((Math.max(ax, bx) + r) / SIZE); cx++)
      for (let cz = Math.floor((Math.min(az, bz) - r) / SIZE); cz <= Math.floor((Math.max(az, bz) + r) / SIZE); cz++) {
        const k = key(cx, cz), bin = grid.get(k);
        if (bin) bin.push(item); else grid.set(k, [item]);
      }
  }
  return (x, z) => !kept(x, z) && !(grid.get(key(Math.floor(x / SIZE), Math.floor(z / SIZE))) ?? []).some(([ax, az, dx, dz, r2]) => {
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
    return (x - ax - dx * t) ** 2 + (z - az - dz * t) ** 2 < r2;
  });
}
