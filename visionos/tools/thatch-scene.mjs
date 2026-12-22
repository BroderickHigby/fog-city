// The game's darker thatch among the grass blades near the cab, for the scene (export-scene.mjs): what the
// app needs to lay core/thatch-shade.mjs's layer over the coastal lawns near the cab.
//
// The game's coastal shader darkens each site's turf near the cab (coastal-shader.mjs amongBlades). The
// scene carries, for each coastal site, the lawn's own lattice near the drive's streets (its corners'
// heights as the city file draws them, the site's raise over the one under it included, and their smooth
// normals; which of its triangles the city draws) and a grid of the turf the eye sees there, cut finer
// than the lattice (thatchCuts: about the site's picture's texel): the shader's own turf (the coastal
// capture's turf picture: turfMap less the shore, as capture-coastal-ground.mjs THATCH_EDITS draws it) x
// the site's outline x what any site drawn over it leaves seen. Only what lies within the blade field's
// radius (and a margin) of the drive's streets is kept, as the tufts are (capture-turf-tufts.mjs).
//
//   thatch.fcm   the layer's materials, one a site (its colour from the site's mean turf colour, the
//                game's lawn finish, see-through by the ramp picture, writing no depth); no nodes
//   thatch.bin   each site's lattice heights and normals (float32), its grid's weights and its lattice's
//                drawn triangles (bytes), at the offsets scene.json's `thatch` names
import { readPNG } from './road-air.mjs';
import { encodePNG, writeFCMesh } from './fcmesh.mjs';
import { streetDistance } from './capture-turf-tufts.mjs';
import { THATCH_SHADE, THATCH_NEAR, THATCH_OPACITY, THATCH_LIFT, LATTICE_M, RAMP, thatchTint, thatchCuts } from '../core/thatch-shade.mjs';

export const THATCH_FILE = 'thatch.fcm';
export const THATCH_BIN = 'thatch.bin';
/** Metres past the blade field's radius from the streets the layer's grid is kept to (the cab off a street's edge). */
export const THATCH_MARGIN_M = 4;
export const THATCH_SOURCE = 'waterfront/landscape/coastal-shader.mjs amongBlades (turf x amongBlades darkened to its shade) on capture-coastal-ground.mjs THATCH_EDITS turf';

/** A picture's value at (x, z) (0..1), filtered between its texels as the GPU reads it, its edge held; 0 off the picture. */
export function pictureAt(picture, image, x, z, { outside = 0 } = {}) {
  const { lo, hi, width, height } = picture;
  if (x < lo[0] || x > hi[0] || z < lo[1] || z > hi[1]) return outside;
  const fi = ((x - lo[0]) / (hi[0] - lo[0])) * width - 0.5, fj = ((z - lo[1]) / (hi[1] - lo[1])) * height - 0.5;
  const i0 = Math.floor(fi), j0 = Math.floor(fj), s = fi - i0, t = fj - j0;
  const px = (i, j) => image.px[(Math.min(height - 1, Math.max(0, j)) * image.width + Math.min(width - 1, Math.max(0, i))) * image.channels] / 255;
  return (px(i0, j0) * (1 - s) + px(i0 + 1, j0) * s) * (1 - t) + (px(i0, j0 + 1) * (1 - s) + px(i0 + 1, j0 + 1) * s) * t;
}

/**
 * The scene's thatch: its files and its entry in scene.json. `coastal` is export-scene's coastal ground
 * (its record and pictures, and each site as the city drew it: rec, site geometry, raise, normals,
 * outline), `segments` the drive's streets (capture-turf-tufts.mjs wayStreets) and `radius` the blade
 * field's (the grass scene's spec).
 */
export function exportThatch({ coastal, segments, radius }) {
  const reach = radius + THATCH_MARGIN_M, toStreet = streetDistance(segments, reach);
  const sites = coastal.sites, alphas = coastal.alpha;
  const blocks = [], views = [], materials = [];
  let offset = 0;
  const put = (bytes) => {
    const at = offset, b = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    blocks.push(b);
    offset += b.length;
    const pad = (4 - (offset % 4)) % 4;
    if (pad) { blocks.push(Buffer.alloc(pad)); offset += pad; }
    return at;
  };
  for (const [k, c] of sites.entries()) {
    const rec = c.rec;
    if (!rec.turf || !rec.turfMean) throw new Error(`thatch: coastal site ${rec.id} has no turf picture (run node visionos/tools/capture-coastal-ground.mjs)`);
    const turf = readPNG(coastal.files.get(rec.turf.file)), alpha = alphas[k];
    // (sites drawn over this one: later in the record and raised over it where the two overlap)
    const over = sites.map((o, j) => ({ o, j })).filter(({ o, j }) => j > k && o.raise > c.raise
      && o.rec.picture.lo[0] < rec.picture.hi[0] && rec.picture.lo[0] < o.rec.picture.hi[0] && o.rec.picture.lo[1] < rec.picture.hi[1] && rec.picture.lo[1] < o.rec.picture.hi[1]);
    const seen = (x, z) => pictureAt(rec.picture, turf, x, z) * pictureAt(rec.picture, alpha, x, z) * over.reduce((p, { o, j }) => p * (1 - pictureAt(o.rec.picture, alphas[j], x, z)), 1);
    // the lattice's corners and drawn triangles (the game's lattice lies on whole 10 m)
    const P = c.site.positions, I = c.site.indices, N = c.normals;
    const index = (v) => {
      const li = Math.round(P[v * 3] / LATTICE_M), lj = Math.round(P[v * 3 + 2] / LATTICE_M);
      if (Math.abs(li * LATTICE_M - P[v * 3]) > 1e-3 || Math.abs(lj * LATTICE_M - P[v * 3 + 2]) > 1e-3) throw new Error(`thatch: ${rec.id}'s corner ${v} is off the game's 10 m lattice`);
      return [li, lj];
    };
    const drawn = [];
    for (let t = 0; t < I.length; t += 3) {
      const corners = [I[t], I[t + 1], I[t + 2]];
      if (!c.outline(corners.map((v) => [P[v * 3], P[v * 3 + 2]]))) continue;
      const at = corners.map(index), ci = Math.min(...at.map((q) => q[0])), cj = Math.min(...at.map((q) => q[1]));
      const nw = at.some((q) => q[0] === ci && q[1] === cj);
      // (the near triangles only: one with a corner within reach of a street)
      const near = corners.some((v) => toStreet(P[v * 3], P[v * 3 + 2]) <= reach + LATTICE_M);
      if (near) drawn.push({ ci, cj, nw, corners });
    }
    if (!drawn.length) continue;
    const n = thatchCuts(rec.picture.texel[0]), step = LATTICE_M / n;
    // the grid's weights over the drawn triangles within reach
    const weights = new Map();
    let gi0 = Infinity, gj0 = Infinity, gi1 = -Infinity, gj1 = -Infinity;
    for (const d of drawn) for (let b = 0; b <= n; b++) for (let a = 0; a <= n; a++) {
      if (d.nw ? a + b > n : a + b < n) continue;
      const gi = d.ci * n + a, gj = d.cj * n + b, key = gi + ',' + gj;
      if (weights.has(key)) continue;
      const x = gi * step, z = gj * step;
      const w = toStreet(x, z) <= reach ? Math.round(255 * seen(x, z)) : 0;
      weights.set(key, w);
      if (w > 0) { gi0 = Math.min(gi0, gi); gj0 = Math.min(gj0, gj); gi1 = Math.max(gi1, gi); gj1 = Math.max(gj1, gj); }
    }
    if (gi1 < gi0) continue;
    // (a corner's step round the kept weights, so a triangle reaching past them is whole)
    gi0--; gj0--; gi1++; gj1++;
    const G = { n, i0: gi0, j0: gj0, w: gi1 - gi0 + 1, h: gj1 - gj0 + 1 };
    const grid = new Uint8Array(G.w * G.h);
    for (let gj = gj0; gj <= gj1; gj++) for (let gi = gi0; gi <= gi1; gi++) grid[(gj - gj0) * G.w + gi - gi0] = weights.get(gi + ',' + gj) ?? 0;
    // the lattice block under the grid, its corners' heights (with the site's raise, as the city draws it) and normals
    const L = { i0: Math.floor(gi0 / n), j0: Math.floor(gj0 / n) };
    L.w = Math.floor(gi1 / n) + 2 - L.i0; L.h = Math.floor(gj1 / n) + 2 - L.j0;
    const heights = new Float32Array(L.w * L.h).fill(NaN), normals = new Float32Array(L.w * L.h * 3), cells = new Uint8Array((L.w - 1) * (L.h - 1));
    let kept = 0;
    for (const d of drawn) {
      if (d.ci < L.i0 || d.cj < L.j0 || d.ci >= L.i0 + L.w - 1 || d.cj >= L.j0 + L.h - 1) continue;
      cells[(d.cj - L.j0) * (L.w - 1) + d.ci - L.i0] |= d.nw ? 1 : 2;
      kept++;
      for (const v of d.corners) {
        const [li, lj] = index(v), o = (lj - L.j0) * L.w + li - L.i0;
        heights[o] = P[v * 3 + 1] + c.raise;
        normals.set([N[v * 3], N[v * 3 + 1], N[v * 3 + 2]], o * 3);
      }
    }
    const tint = thatchTint(rec.turfMean);
    materials.push({ name: `thatch-${rec.id}`, base: [...tint.map((v) => +v.toFixed(6)), +THATCH_OPACITY.toFixed(6)], roughness: 1, metallic: 0, opacityTex: 0, alpha: 'blend', depthWrite: false, wrap: 'clamp', filter: 'linear' });
    views.push({
      id: rec.id, material: materials.length - 1, turfMean: rec.turfMean, triangles: kept,
      lattice: { i0: L.i0, j0: L.j0, w: L.w, h: L.h, heights: put(heights), normals: put(normals), cells: put(cells) },
      grid: { ...G, weights: put(grid), turf: +([...grid].reduce((s, v) => s + v, 0) / 255).toFixed(1) },
    });
  }
  const ramp = encodePNG(RAMP, 1, 1, Uint8Array.from({ length: RAMP }, (_, i) => i));
  const fcm = writeFCMesh({ materials, images: [{ name: 'thatch-ramp', bytes: ramp, mime: 'image/png' }], nodes: [], meta: { kind: 'thatch' } });
  const bin = Buffer.concat(blocks);
  return {
    files: [[THATCH_FILE, fcm], [THATCH_BIN, bin]],
    view: {
      file: THATCH_FILE, source: THATCH_SOURCE, data: { file: THATCH_BIN, bytes: bin.length },
      shade: THATCH_SHADE, near: THATCH_NEAR, radius, opacity: +THATCH_OPACITY.toFixed(6), lift: THATCH_LIFT, latticeM: LATTICE_M, ramp: RAMP, marginM: THATCH_MARGIN_M,
      sites: views,
    },
  };
}

/** The scene's sites as core/thatch-shade.mjs thatchMesh takes them, from scene.json's `thatch` and thatch.bin. */
export function decodeThatch(view, bin) {
  const f32 = (at, count) => new Float32Array(bin.buffer.slice(bin.byteOffset + at, bin.byteOffset + at + count * 4));
  const u8 = (at, count) => new Uint8Array(bin.buffer.slice(bin.byteOffset + at, bin.byteOffset + at + count));
  return view.sites.map((s) => ({
    id: s.id, material: s.material,
    lattice: { ...s.lattice, heights: f32(s.lattice.heights, s.lattice.w * s.lattice.h), normals: f32(s.lattice.normals, s.lattice.w * s.lattice.h * 3), cells: u8(s.lattice.cells, (s.lattice.w - 1) * (s.lattice.h - 1)) },
    grid: { ...s.grid, weights: u8(s.grid.weights, s.grid.w * s.grid.h) },
  }));
}
