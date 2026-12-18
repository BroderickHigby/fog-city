// Mapped lawns past the turf radius. The near turf (src/render/grass.ts) drapes each DataSF lawn on
// the terrain only within GRASS_RADIUS (550 m) of the player. Beyond it the ground used to show
// a lawn only where the ground-cover guesses happened to agree: a 10 m near-tile vertex touching
// the road mask stays grey, and a 100 m far-lattice vertex is green only in open land or one of the
// big parks. Narrow lawns (median strips, schoolyards, squares between dense blocks) went grey.
//
// This rasterises the same lawn polygons (street-grass.json, as the game loads them) into one
// coverage texture over the far-city mask's square (MASK, 7.3 m texels). ground-cover.js reads it
// in the near-ground shader past the turf radius and in the far-ground shader, and tints lawn
// ground green there, so fcGroundCover grows grass on it. Pure: no three.js.
import { MASK } from '../far-city/mask-layout.mjs';

/** The square the lawn texture covers: the far-city mask's (every far cell, every lawn). */
export const LAWN_COVER = Object.freeze({
  size: MASK.size,
  x0: MASK.x0,
  z0: MASK.z0,
  spanM: MASK.spanM,
  /** Sub-rows per texel row: coverage is exact across a row, sampled down it. */
  sub: 4,
  /**
   * Golden Gate Park's far ground is its own photograph (golden-gate-park/terrain-material.js), and
   * its near ground is park green already (src/render/parks.ts): lawns there are left out.
   */
  skip: Object.freeze([[-10320, 2300, -5220, 3500]]),
});

/**
 * Coverage (0..255 per texel, row 0 the north edge) of `lawns` ({ rings: [[x, z, x, z, ...], ...] }:
 * the outer ring and its holes, world metres) over the square in `layout`. Overlapping pieces
 * clamp at full; a ring's holes subtract (even-odd within each lawn).
 */
export function rasterLawns(lawns, layout = LAWN_COVER) {
  const { size: N, x0, z0, spanM, sub = 4, skip = [] } = layout;
  const cell = spanM / N, acc = new Float32Array(N * N);
  const cross = [];
  for (const lawn of lawns ?? []) {
    const rings = (lawn?.rings ?? []).filter(r => Array.isArray(r) && r.length >= 6);
    if (!rings.length) continue;
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const r of rings) for (let i = 0; i + 1 < r.length; i += 2) {
      minX = Math.min(minX, r[i]); maxX = Math.max(maxX, r[i]);
      minZ = Math.min(minZ, r[i + 1]); maxZ = Math.max(maxZ, r[i + 1]);
    }
    if (!(maxX > minX && maxZ > minZ)) continue;
    if (skip.some(([a, b, c, d]) => minX >= a && maxX <= c && minZ >= b && maxZ <= d)) continue;
    const k0 = Math.max(0, Math.floor((minZ - z0) / cell)), k1 = Math.min(N - 1, Math.floor((maxZ - z0) / cell));
    for (let k = k0; k <= k1; k++) {
      for (let s = 0; s < sub; s++) {
        const z = z0 + (k + (s + 0.5) / sub) * cell;
        cross.length = 0;
        for (const r of rings) {
          const n = r.length >> 1;
          for (let i = 0, j = n - 1; i < n; j = i++) {
            const za = r[2 * j + 1], zb = r[2 * i + 1];
            if ((za > z) === (zb > z)) continue;
            const xa = r[2 * j], xb = r[2 * i];
            cross.push(xa + (z - za) / (zb - za) * (xb - xa));
          }
        }
        if (cross.length < 2) continue;
        cross.sort((a, b) => a - b);
        for (let c = 0; c + 1 < cross.length; c += 2) {
          // The span [a, b] in texel units, its exact overlap with each texel of the row.
          const a = Math.max(0, (cross[c] - x0) / cell), b = Math.min(N, (cross[c + 1] - x0) / cell);
          if (!(b > a)) continue;
          const row = k * N;
          for (let i = Math.floor(a); i < b && i < N; i++) acc[row + i] += (Math.min(b, i + 1) - Math.max(a, i)) / sub;
        }
      }
    }
  }
  const out = new Uint8Array(N * N);
  for (let i = 0; i < acc.length; i++) out[i] = Math.round(Math.min(1, acc[i]) * 255);
  return out;
}

/** The texture's placement for the shader: (x0, z0, 1 / span, on). */
export function lawnRect(layout = LAWN_COVER, on = true) {
  return [layout.x0, layout.z0, 1 / layout.spanM, on ? 1 : 0];
}
