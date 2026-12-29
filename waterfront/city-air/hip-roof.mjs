// The Presidio's old army houses and barracks have low hipped roofs of red clay tile (gray shingle on some of
// the small ones), with eaves past the walls. The survey gives a flat top, so the city drew them as flat blocks.
// Pure: roof-detail.mjs draws the result in the tile's roof mesh, in place of the parapet and the roof equipment.
import { inPresidio, inPresidioHeights } from '../../src/render/facade-finish.ts';
import { TREE_TOWERS } from '../presidio/tree-towers.mjs';
import { POST_PARCEL } from '../load-time/house-facts.mjs';

const TILE = [[0.24, 0.078, 0.044], [0.21, 0.072, 0.044], [0.26, 0.092, 0.054]];
const SHINGLE = [0.115, 0.105, 0.098];
const FASCIA = [0.62, 0.58, 0.5], SOFFIT = [0.3, 0.28, 0.25];
/** Rise over run (about 23 degrees), how far the eaves stand out, and the fascia board's height, in meters. */
export const PITCH = 0.42, EAVE_M = 0.6, FASCIA_M = 0.22;

export { inPresidio };

/** The assessor's use of a building's own parcel. The whole Army post is one parcel, whose use says nothing about a building. */
const assessed = (b) => Boolean(b.meta?.use) && b.meta.parcel !== POST_PARCEL;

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
  if (!inPresidio(pts[0][0], pts[0][1]) || assessed(b) || b.meta?.towerOf || (b.meta?.tower && !TREE_TOWERS.has(b.meta.tower)) || H < 4.5 || H > 17 || area < 90) return null;
  const box = ringBox(pts);
  if (!box || area / box.size < 0.65 || box.wide < 3 || box.wide > 12) return null;
  return box;
}

// Presidio Heights (src/render/facade-finish.ts inPresidioHeights): the big houses of 1900 to 1930 have steep hipped
// roofs of slate or dark shingle, a few of red clay tile (Mediterranean), with deep eaves. The survey gives flat tops.
const SLATE = [[0.085, 0.088, 0.095], [0.1, 0.098, 0.1], [0.07, 0.072, 0.078], [0.12, 0.1, 0.085], [0.095, 0.075, 0.062]];
/** Rise over run of a Presidio Heights roof (about 33 degrees). */
export const HEIGHTS_PITCH = 0.65;

/** The hipped roof of a house of Presidio Heights, or null: a residential block of a house's size and a plain shape,
 *  no tower on it. The box carries the roof's pitch and its slate (or tile) colour pick. */
export function heightsRoof(b, pts, H, area) {
  const cx = pts.reduce((s, p) => s + p[0], 0) / pts.length, cz = pts.reduce((s, p) => s + p[1], 0) / pts.length;
  if (!inPresidioHeights(cx, cz) || inPresidio(cx, cz) || b.meta?.towerOf || b.meta?.tower || String(b.id).endsWith('-tower') || H < 5 || H > 17 || area < 60 || area > 700) return null;
  const use = String(b.meta?.use ?? '').toLowerCase();
  if (use && !use.includes('residential') && !use.includes('mixed')) return null;
  const box = ringBox(pts);
  if (!box || area / box.size < 0.62 || box.wide < 3 || box.wide > 11) return null;
  return { ...box, pitch: HEIGHTS_PITCH, heights: true };
}

/** A block wider than this (half width, m) has sloped tile sides that run in `DECK_RUN` meters to a flat deck. */
const DECK_FROM = 12, DECK_RUN = 7;

/** The rectangles that a building with wings is made of, or a hall as one: each gets its own roof. A wing's
 * rectangle runs through the main block, so that the ridges meet. Null for sheds, towers and buildings in the city. */
export function wingRoofs(b, pts, H, area) {
  if (!inPresidio(pts[0][0], pts[0][1]) || assessed(b) || b.meta?.towerOf || b.meta?.tower || String(b.id).endsWith('-tower') || H < 4.5 || H > 23 || area < 200) return null;
  const box = ringBox(pts);
  if (!box) return null;
  const { cx, cz, ux, uz } = box, vx = -uz, vz = ux;
  const local = pts.map(([x, z]) => [(x - cx) * ux + (z - cz) * uz, (x - cx) * vx + (z - cz) * vz]);
  const lines = (k) => {
    const out = [];
    for (const v of local.map((p) => p[k]).sort((a, c) => a - c)) if (!out.length || v - out.at(-1) > 1.6) out.push(v);
    return out;
  };
  const S = lines(0), T = lines(1), solid = S.slice(1).map((s1, i) => T.slice(1).map((t1, j) => contains(local, (S[i] + s1) / 2, (T[j] + t1) / 2)));
  const open = solid.map((row) => [...row]), roofs = [];
  while (roofs.length < 8) {
    let best = null;
    for (let i = 0; i < solid.length; i++) for (let j = 0; j < T.length - 1; j++) for (let e = j; e < T.length - 1; e++) {
      for (let k = i; k < solid.length; k++) {
        let full = true, fresh = 0;
        for (let n = j; n <= e && full; n++) full = solid[k][n];
        if (!full) break;
        for (let m = i; m <= k; m++) for (let n = j; n <= e; n++) if (open[m][n]) fresh += (S[m + 1] - S[m]) * (T[n + 1] - T[n]);
        // New ground first; between equals, the larger rectangle.
        const long = S[k + 1] - S[i], deep = T[e + 1] - T[j], score = fresh + long * deep * 0.01;
        if (fresh > 24 && Math.min(long, deep) > 4.4 && (!best || score > best.score)) best = { score, i, j, k, e, long, deep };
      }
    }
    if (!best) break;
    for (let m = best.i; m <= best.k; m++) for (let n = best.j; n <= best.e; n++) open[m][n] = false;
    const s = (S[best.i] + S[best.k + 1]) / 2, t = (T[best.j] + T[best.e + 1]) / 2, turn = best.deep > best.long;
    roofs.push({ cx: cx + ux * s + vx * t, cz: cz + uz * s + vz * t, ux: turn ? vx : ux, uz: turn ? vz : uz,
      long: Math.max(best.long, best.deep) / 2, wide: Math.min(best.long, best.deep) / 2 });
  }
  return roofs.length ? roofs : null;
}

function contains(ring, x, z) {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i], b = ring[j];
    if ((a[1] > z) !== (b[1] > z) && x < ((b[0] - a[0]) * (z - a[1])) / (b[1] - a[1]) + a[0]) hit = !hit;
  }
  return hit;
}

/** Draw it into B (roof-detail.mjs Buffers) with its eaves at height y. `r` is the parcel's own random stream. */
export function addHipRoof(B, box, y, r, small = false) {
  const pitch = box.pitch ?? PITCH;
  const { cx, cz, ux, uz } = box, vx = -uz, vz = ux, L = box.long + EAVE_M, W = box.wide + EAVE_M, run = box.wide > DECK_FROM ? DECK_RUN : W, rise = run * pitch, ridge = L - run, deck = W - run;
  const P = (s, t, h) => [cx + ux * s + vx * t, y + h, cz + uz * s + vz * t];
  const tile = box.heights ? (r(93) < 0.14 ? TILE[Math.floor(r(91) * TILE.length)] : SLATE[Math.floor(r(91) * SLATE.length)])
    : small && r(90) < 0.4 ? SHINGLE : TILE[Math.floor(r(91) * TILE.length)], k = 0.9 + 0.2 * r(92);
  const face = (points, s, t) => {
    const n = 1 / Math.hypot(1, pitch), normal = [(ux * s + vx * t) * pitch * n, n, (uz * s + vz * t) * pitch * n];
    const c = tile.map((v) => v * k);
    const at = points.map((p) => B.v(...p, ...normal, c));
    for (let i = 1; i < at.length - 1; i++) B.idx.push(at[0], at[i], at[i + 1]);
  };
  const top = FASCIA_M;
  face([P(-L, W, top), P(L, W, top), P(ridge, deck, top + rise), P(-ridge, deck, top + rise)], 0, 1);
  face([P(L, -W, top), P(-L, -W, top), P(-ridge, -deck, top + rise), P(ridge, -deck, top + rise)], 0, -1);
  face([P(L, W, top), P(L, -W, top), ...(deck ? [P(ridge, -deck, top + rise)] : []), P(ridge, deck, top + rise)], 1, 0);
  face([P(-L, -W, top), P(-L, W, top), ...(deck ? [P(-ridge, deck, top + rise)] : []), P(-ridge, -deck, top + rise)], -1, 0);
  if (deck) B.quad([P(-ridge, -deck, top + rise), P(ridge, -deck, top + rise), P(ridge, deck, top + rise), P(-ridge, deck, top + rise)], [0, 1, 0], SHINGLE);
  for (const [a, b, s, t] of [[[-L, W], [L, W], 0, 1], [[L, -W], [-L, -W], 0, -1], [[L, W], [L, -W], 1, 0], [[-L, -W], [-L, W], -1, 0]]) {
    B.quad([P(...a, 0), P(...b, 0), P(...b, top), P(...a, top)], [ux * s + vx * t, 0, uz * s + vz * t], FASCIA);
  }
  B.quad([P(-L, -W, 0), P(L, -W, 0), P(L, W, 0), P(-L, W, 0)], [0, -1, 0], SOFFIT);
}
