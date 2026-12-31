// The game's darker thatch among the grass blades near the cab (waterfront/landscape/coastal-shader.mjs) as
// the app draws it.
//
// The game's coastal lawns darken their own turf near the cab, where the blade field draws blades over it:
//
//   float amongBlades = 1.0 - smoothstep( grassKeep.z * 0.35, grassKeep.z, distance( coastXZ, grassFocus.xy ) );
//   diffuseColor.rgb *= mix( vec3( 1.0 ), vec3( 0.7, 0.76, 0.66 ), turf * amongBlades );
//
// (grassKeep.z the field's radius, grassFocus the cab each frame, turf the site's turf raster less the
// shore). RealityKit's lawn is a baked picture with no shader of its own, so the app lays a see-through
// layer over the lawn near the cab instead: coplanar with the lawn's own triangles (each triangle of the
// game's lattice in its 2.5 m parts cut into a finer grid of the same diagonal), a few millimetres up, drawn after
// the lawn. Its opacity at a corner is THATCH_OPACITY x the site's visible turf there x amongBlades (the
// opacity read from a ramp picture by the corner's u), its colour the site's mean turf colour x
// thatchTint's factor: over a lawn of that colour c, lit(c)(1 - a) + a lit(b) is lit(c) x the game's
// mix(1, shade, turf x among) exactly; over other colours the error is under a tenth of the difference.
// These are those sums in JavaScript (for the scene's export, the preview and the reference the app is
// held to); the kit's ThatchShade.swift makes the same mesh, and visionos/tests/drift-guard.spec-node.mjs
// holds coastal-shader.mjs's lines to them.

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const smoothstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

/** coastal-shader.mjs: the colour the thatch is multiplied to among the blades, and where they begin to thin (x the field's radius). */
export const THATCH_SHADE = Object.freeze([0.7, 0.76, 0.66]);
export const THATCH_NEAR = 0.35;
/** The layer's most opacity: the deepest darkening of the three channels (blue's), so no channel's colour goes below 0. */
export const THATCH_OPACITY = Math.max(...THATCH_SHADE.map((m) => 1 - m));
/** How far the layer lies over the lawn (under the 1 cm a site drawn over another is raised: export-scene COASTAL_STACK_M). */
export const THATCH_LIFT = 0.005;
/**
 * The lattice the layer is cut from: the game's in its parts (landscape/patch.mjs PATCH_CELL / PATCH_PARTS, 10 m / 4: a
 * cell where the ground leaves the plane between its corners is laid in parts of 2.5 m, and a flat cell's two triangles
 * are its parts' on the same diagonal, so its 2.5 m points lie on them), and the finest step the layer is cut to.
 */
export const LATTICE_M = 2.5;
export const FINEST_M = 0.5;
/** The ramp picture's width: its texel i holds i (raw), read between texels by the corner's u. */
export const RAMP = 256;

/** coastal-shader.mjs amongBlades at `distance` metres from the cab, for the field's `radius`. */
export function amongBlades(distance, radius) {
  return 1 - smoothstep(radius * THATCH_NEAR, radius, distance);
}

/** The layer's linear colour for a lawn whose mean turf colour is `mean` (linear): mean x (1 - (1 - shade) / opacity). */
export function thatchTint(mean) {
  return mean.map((c, k) => c * (1 - (1 - THATCH_SHADE[k]) / THATCH_OPACITY));
}

/** The u that reads `v` (0..1) from the ramp picture, filtered between its texels. */
export const rampU = (v) => (clamp(v, 0, 1) * (RAMP - 1) + 0.5) / RAMP;

/** How many steps a lattice leg is cut into for a site whose picture's texel is `texelM`: about a texel, no finer than FINEST_M. */
export function thatchCuts(texelM) {
  return Math.min(Math.round(LATTICE_M / FINEST_M), Math.max(1, Math.ceil(LATTICE_M / texelM - 1e-9)));
}

/**
 * A site's layer near the cab at (fx, fz): positions about `origin` (metres), normals, uvs and indices.
 * `site` is as the scene keeps it (export: thatch-scene.mjs; decodeThatch): the lattice block (i0, j0, w, h
 * in `latticeM` steps from the city's origin, the scene's `latticeM`, its lattice lying on whole steps; heights with NaN where
 * the site has no corner, normals; cells: bit 1 the north-west triangle drawn, bit 2 the south-east one) and
 * the grid of weights (n cuts a leg; i0, j0, w, h in grid steps from the origin; 0..255 each). A triangle is made where its
 * lattice triangle is drawn and any of its corners has a weight within `radius`.
 */
export function thatchMesh(site, fx, fz, { radius, origin = [0, 0, 0], lift = THATCH_LIFT, latticeM = LATTICE_M }) {
  const { lattice: L, grid: G } = site, n = G.n, step = latticeM / n;
  const gi0 = Math.max(G.i0, Math.ceil((fx - radius) / step)), gi1 = Math.min(G.i0 + G.w - 1, Math.floor((fx + radius) / step));
  const gj0 = Math.max(G.j0, Math.ceil((fz - radius) / step)), gj1 = Math.min(G.j0 + G.h - 1, Math.floor((fz + radius) / step));
  const positions = [], normals = [], uvs = [], indices = [];
  if (gi1 <= gi0 || gj1 <= gj0) return { positions, normals, uvs, indices };
  const cols = gi1 - gi0 + 1, at = new Int32Array(cols * (gj1 - gj0 + 1)).fill(-1), value = new Float64Array(at.length);
  for (let gj = gj0; gj <= gj1; gj++) for (let gi = gi0; gi <= gi1; gi++) {
    const w = G.weights[(gj - G.j0) * G.w + gi - G.i0];
    const x = gi * step, z = gj * step;
    value[(gj - gj0) * cols + gi - gi0] = w > 0 ? (w / 255) * amongBlades(Math.hypot(x - fx, z - fz), radius) : 0;
  }
  // (a corner on the lattice's own triangle: the heights and normals of the lattice corners it lies between)
  const latticeAt = (li, lj) => (li < L.i0 || lj < L.j0 || li >= L.i0 + L.w || lj >= L.j0 + L.h ? -1 : (lj - L.j0) * L.w + li - L.i0);
  const vertex = (gi, gj) => {
    const k = (gj - gj0) * cols + gi - gi0;
    if (at[k] >= 0) return at[k];
    const ci = Math.floor(gi / n), cj = Math.floor(gj / n), a = gi - ci * n, b = gj - cj * n;
    // (barycentric on the north-west triangle when a + b <= n, else the south-east; a corner with no weight is never read)
    const terms = a + b <= n
      ? [[ci, cj, n - a - b], [ci + 1, cj, a], [ci, cj + 1, b]]
      : [[ci + 1, cj + 1, a + b - n], [ci, cj + 1, n - a], [ci + 1, cj, n - b]];
    let y = 0, nx = 0, ny = 0, nz = 0;
    for (const [li, lj, t] of terms) {
      if (t === 0) continue;
      const v = latticeAt(li, lj);
      if (v < 0 || Number.isNaN(L.heights[v])) return (at[k] = -2);
      y += L.heights[v] * t; nx += L.normals[v * 3] * t; ny += L.normals[v * 3 + 1] * t; nz += L.normals[v * 3 + 2] * t;
    }
    const l = Math.hypot(nx, ny, nz) || 1;
    at[k] = positions.length / 3;
    positions.push(gi * step - origin[0], y / n + lift - origin[1], gj * step - origin[2]);
    normals.push(nx / l, ny / l, nz / l);
    uvs.push(rampU(value[k]), 0.5);
    return at[k];
  };
  const cellBit = (gi, gj, upper) => {
    const ci = Math.floor(gi / n), cj = Math.floor(gj / n);
    if (ci < L.i0 || cj < L.j0 || ci >= L.i0 + L.w - 1 || cj >= L.j0 + L.h - 1) return false;
    return (L.cells[(cj - L.j0) * (L.w - 1) + ci - L.i0] & (upper ? 1 : 2)) !== 0;
  };
  const tri = (p, q, r) => {
    if (!(value[(p[1] - gj0) * cols + p[0] - gi0] > 0 || value[(q[1] - gj0) * cols + q[0] - gi0] > 0 || value[(r[1] - gj0) * cols + r[0] - gi0] > 0)) return;
    const a = vertex(...p), b = vertex(...q), c = vertex(...r);
    if (a < 0 || b < 0 || c < 0) return;
    indices.push(a, b, c);
  };
  for (let gj = gj0; gj < gj1; gj++) for (let gi = gi0; gi < gi1; gi++) {
    // (the game's lattice diagonal, a + nx to a + 1: the north-west half then the south-east, wound up;
    // each half lies in one of the lattice's triangles, the one its corners' sums fall in)
    const sum = (gi - Math.floor(gi / n) * n) + (gj - Math.floor(gj / n) * n);
    if (cellBit(gi, gj, sum + 1 <= n)) tri([gi, gj], [gi, gj + 1], [gi + 1, gj]);
    if (cellBit(gi, gj, sum + 2 <= n)) tri([gi + 1, gj], [gi, gj + 1], [gi + 1, gj + 1]);
  }
  return { positions, normals, uvs, indices };
}
