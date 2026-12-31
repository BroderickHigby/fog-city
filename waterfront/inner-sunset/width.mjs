// The Inner Sunset's streets as wide as the real streets (the city's own street data, issue: see README.md).
//
// The fault. The road graph gives every street the default width of its class (roads.ts): a residential street 11 m from kerb to
// kerb, a collector 11.4 m. The Sunset's east-west streets are 50 ft (15.2 m) between the kerbs, and Irving Street 56 ft (17.1 m),
// so the game drew them about 4 m too narrow, with wide empty verges between the kerb and the houses. A few hillside lanes are
// narrower than the default (9.1 m).
//
// The measure. width-make.mjs reads three DataSF datasets (all PDDL 1.0): Right of Way Polygons (Public Works), Sidewalk Widths
// (SFMTA, 2014) and Curbs and Islands (2016). A street is corrected only where two independent measures agree within 1.5 m: the
// right of way less its sidewalks, and the distance between the kerb lines. The rows it wrote are width-rows.json.
//
// The correction: each street keeps its id, nodes, line and lanes; only its width changes. The rows go into
// street-fixes/street-widths.mjs, so the baked road ribbons, junction paint, signals and corner posts follow.
import data from './width-rows.json' with { type: 'json' };

export const INNER_SUNSET_ROWS = Object.freeze(data.rows.map((r) => Object.freeze({ ...r })));
export const INNER_SUNSET_EDGES = new Set(INNER_SUNSET_ROWS.map((r) => r.id));
/** Every corner of a corrected street. */
export const INNER_SUNSET_NODES = Object.freeze([...new Set(INNER_SUNSET_ROWS.flatMap((r) => [r.a, r.b]))]);

/** The rows of street-fixes/street-widths.mjs. */
export const INNER_SUNSET_FIXES = Object.freeze(INNER_SUNSET_ROWS.map(({ id, lanes, was, widthM, points }) => Object.freeze({
  id, lanes, was, widthM, before: points, after: points,
})));

import widthDetail from '../street-fixes/street-widths.json' with { type: 'json' };
import { streetTrunkRadius } from '../street-canopy/trunks.mjs';

/** Each corrected street's segments, with its new half width and the half width it had. */
const SEGMENTS = INNER_SUNSET_ROWS.flatMap((r) => r.points.slice(1).map((q, i) => ({ a: r.points[i], b: q, half: r.widthM / 2, was: r.was / 2 })));
/** A post this near a block's end stands in the junction, which street-widths.json lays; a corner post may stand this far past it. */
const JUNCTION_M = 9, CORNER_M = 14;
/** [x0, x1, z0, z1]: every corrected segment, with room for a corner post past a block's end and a post beside the widest street. */
const BOX = (() => {
  const reach = CORNER_M + Math.max(...SEGMENTS.map((s) => Math.max(s.half, s.was))) + 4, xs = SEGMENTS.flatMap((s) => [s.a[0], s.b[0]]), zs = SEGMENTS.flatMap((s) => [s.a[1], s.b[1]]);
  return [Math.min(...xs) - reach, Math.max(...xs) + reach, Math.min(...zs) - reach, Math.max(...zs) + reach];
})();
/** How far behind the new kerb a moved post and a moved tree stand, metres (as on Arguello Boulevard). */
export const POST_BACK_M = 0.6, TREE_BACK_M = 0.9;

/**
 * The corrected block a point stands beside: { d, nx, nz, half, was } (distance from the line, the unit step outwards and the
 * street's new and old half widths), or null. `corner`: a corner post, which stands past the end of its block.
 */
export function besideInnerSunset(x, z, corner = false) {
  // (most of the city's 48,000 street trees are far from the district: one box test instead of every segment)
  if (x < BOX[0] || x > BOX[1] || z < BOX[2] || z > BOX[3]) return null;
  let best = null;
  for (const { a: [ax, az], b: [bx, bz], half, was } of SEGMENTS) {
    const dx = bx - ax, dz = bz - az, L = Math.hypot(dx, dz), t = ((x - ax) * dx + (z - az) * dz) / L;
    if (corner ? t < -CORNER_M || t > L + CORNER_M : t < JUNCTION_M || t > L - JUNCTION_M) continue;
    const px = ax + dx / L * t, pz = az + dz / L * t, d = Math.hypot(x - px, z - pz);
    if (d > Math.max(half, was) + 4) continue;
    if (!best || d < best.d) best = { d, nx: d ? (x - px) / d : 0, nz: d ? (z - pz) / d : 0, half, was };
  }
  return best;
}

/** [x, z] stepped out behind the new kerb, or null when the point is not inside it (a narrower street moves nothing). */
export function stepOutInnerSunset(x, z, back, corner = false) {
  const at = besideInnerSunset(x, z, corner);
  if (!at || at.half <= at.was) return null;
  const to = at.half + back;
  if (at.d >= to || at.d > at.half + 2) return null;
  const r2 = (v) => Math.round(v * 100) / 100;
  return [r2(x + at.nx * (to - at.d)), r2(z + at.nz * (to - at.d))];
}

const NODES = new Set(INNER_SUNSET_NODES);
const PATCHES = new Map(widthDetail.junctions.filter((j) => NODES.has(j.id)).map((j) => [j.id, j]));
function onPatch(j, x, z) {
  const px = x - j.x, pz = z - j.z, r = j.ring;
  let inside = false;
  for (let i = 0, k = r.length - 2; i < r.length; k = i, i += 2) {
    const [ax, az, bx, bz] = [r[i], r[i + 1], r[k], r[k + 1]];
    if ((az > pz) !== (bz > pz) && px < (bx - ax) * (pz - az) / (bz - az) + ax) inside = !inside;
  }
  return inside;
}
/** A corner post moved on, away from its node, until it stands POST_BACK_M clear of the junction's patch. */
function offPatch(node, x, z) {
  const j = PATCHES.get(node);
  if (!j) return null;
  const clear = (a, b) => !onPatch(j, a, b) && [0, 1, 2, 3, 4, 5, 6, 7].every((i) => !onPatch(j, a + POST_BACK_M * Math.cos(i * Math.PI / 4), b + POST_BACK_M * Math.sin(i * Math.PI / 4)));
  if (clear(x, z)) return null;
  const d = Math.hypot(x - j.x, z - j.z) || 1, ux = (x - j.x) / d, uz = (z - j.z) / d;
  for (let s = 0.1; s < 6; s += 0.1) if (clear(x + ux * s, z + uz * s)) return [Math.round((x + ux * s) * 100) / 100, Math.round((z + uz * s) * 100) / 100];
  return null;
}
const movePosts = (list, corner = false) => list?.map((r) => {
  if (corner && !NODES.has(r.node)) return r;
  let p = stepOutInnerSunset(r.x, r.z, POST_BACK_M, corner);
  if (corner) p = offPatch(r.node, ...(p ?? [r.x, r.z])) ?? p;
  return p ? { ...r, x: p[0], z: p[1] } : r;
});

/** Street detail ({ furniture, signs }) with the stop signs, signal poles, corner posts and kerb signs behind the new kerbs. */
export function correctInnerSunsetDetail(detail) {
  const out = { ...detail };
  if (detail.furniture) out.furniture = { ...detail.furniture, signals: movePosts(detail.furniture.signals), stopSigns: movePosts(detail.furniture.stopSigns) };
  if (detail.signs) out.signs = { ...detail.signs, corners: movePosts(detail.signs.corners, true), curb: movePosts(detail.signs.curb) };
  return out;
}

/** street-trees.json rows with the kerb trees of the wider streets behind the new kerb. Rows are copied, not changed. */
export function correctInnerSunsetTrees(rows, classes) {
  return rows.map((row) => {
    const p = stepOutInnerSunset(row[1], row[2], Math.max(TREE_BACK_M, streetTrunkRadius(row, classes) + 0.15));
    return p ? [row[0], p[0], p[1], ...row.slice(3)] : row;
  });
}
