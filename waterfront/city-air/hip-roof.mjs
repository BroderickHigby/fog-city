// The Presidio's old army houses and barracks have low hipped roofs of red clay tile (gray shingle on some of
// the small ones), with eaves past the walls. The survey gives a flat top, so the city drew them as flat blocks.
// Pure: roof-detail.mjs draws the result in the tile's roof mesh, in place of the parapet and the roof equipment.
import { TREE_TOWERS } from '../presidio/tree-towers.mjs';

const TILE = [[0.24, 0.078, 0.044], [0.21, 0.072, 0.044], [0.26, 0.092, 0.054]];
const SHINGLE = [0.115, 0.105, 0.098];
const FASCIA = [0.62, 0.58, 0.5], SOFFIT = [0.3, 0.28, 0.25];
/** Rise over run (about 23 degrees), how far the eaves stand out, and the fascia board's height, in meters. */
export const PITCH = 0.42, EAVE_M = 0.6, FASCIA_M = 0.22;

/** Inside the Presidio: west of Lyon Street, north of the West Pacific Avenue wall, east of the bridge's toll plaza. */
export const inPresidio = (x, z) => x < -4690 + 0.12 * z && x > -7500 && z > -1350 && z < 250;

/** The smallest rectangle around a ring: { cx, cz, ux, uz (long axis), long, wide } with half sizes. */
export function ringBox(pts) {
  let best = null;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length], l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (l < 1) continue;
    const ux = (b[0] - a[0]) / l, uz = (b[1] - a[1]) / l;
    let s0 = Infinity, s1 = -Infinity, t0 = Infinity, t1 = -Infinity;
    for (const [x, z] of pts) {
      const s = x * ux + z * uz, t = -x * uz + z * ux;
      s0 = Math.min(s0, s); s1 = Math.max(s1, s); t0 = Math.min(t0, t); t1 = Math.max(t1, t);
    }
    const size = (s1 - s0) * (t1 - t0);
    if (best && size >= best.size) continue;
    const s = (s0 + s1) / 2, t = (t0 + t1) / 2, turn = t1 - t0 > s1 - s0;
    best = { size, cx: s * ux - t * uz, cz: s * uz + t * ux, ux: turn ? -uz : ux, uz: turn ? ux : uz,
      long: Math.max(s1 - s0, t1 - t0) / 2, wide: Math.min(s1 - s0, t1 - t0) / 2 };
  }
  return best;
}

/** The hipped roof of a parcel, or null: a block of a house's or a barracks' size, in the Presidio, with no
 * tower on it but a tree the survey took for one. Shallow bays and porches end under the eaves. */
export function hipRoof(b, pts, H, area) {
  if (!inPresidio(pts[0][0], pts[0][1]) || b.meta?.use || b.meta?.towerOf || (b.meta?.tower && !TREE_TOWERS.has(b.meta.tower)) || H < 4.5 || H > 17 || area < 90) return null;
  const box = ringBox(pts);
  if (!box || area / box.size < 0.65 || box.wide < 3 || box.wide > 12) return null;
  return box;
}

/** Draw it into B (roof-detail.mjs Buffers) with its eaves at height y. `r` is the parcel's own random stream. */
export function addHipRoof(B, box, y, r, small = false) {
  const { cx, cz, ux, uz } = box, vx = -uz, vz = ux, L = box.long + EAVE_M, W = box.wide + EAVE_M, rise = W * PITCH, ridge = L - W;
  const P = (s, t, h) => [cx + ux * s + vx * t, y + h, cz + uz * s + vz * t];
  const tile = small && r(90) < 0.4 ? SHINGLE : TILE[Math.floor(r(91) * TILE.length)], k = 0.9 + 0.2 * r(92);
  const face = (points, s, t) => {
    const n = 1 / Math.hypot(1, PITCH), normal = [(ux * s + vx * t) * PITCH * n, n, (uz * s + vz * t) * PITCH * n];
    const c = tile.map((v) => v * k);
    const at = points.map((p) => B.v(...p, ...normal, c));
    for (let i = 1; i < at.length - 1; i++) B.idx.push(at[0], at[i], at[i + 1]);
  };
  const top = FASCIA_M;
  face([P(-L, W, top), P(L, W, top), P(ridge, 0, top + rise), P(-ridge, 0, top + rise)], 0, 1);
  face([P(L, -W, top), P(-L, -W, top), P(-ridge, 0, top + rise), P(ridge, 0, top + rise)], 0, -1);
  face([P(L, W, top), P(L, -W, top), P(ridge, 0, top + rise)], 1, 0);
  face([P(-L, -W, top), P(-L, W, top), P(-ridge, 0, top + rise)], -1, 0);
  for (const [a, b, s, t] of [[[-L, W], [L, W], 0, 1], [[L, -W], [-L, -W], 0, -1], [[L, W], [L, -W], 1, 0], [[-L, -W], [-L, W], -1, 0]]) {
    B.quad([P(...a, 0), P(...b, 0), P(...b, top), P(...a, top)], [ux * s + vx * t, 0, uz * s + vz * t], FASCIA);
  }
  B.quad([P(-L, -W, 0), P(L, -W, 0), P(L, W, 0), P(-L, W, 0)], [0, -1, 0], SOFFIT);
}
