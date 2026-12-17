// The game's road wear as the drive draws it: waterfront/street-repairs lays it out (paint.mjs
// roadWear: oil lines down each lane, asphalt patches, manholes, drain grates, faded old crosswalk
// bars), index.js decalMesh makes it one mesh, a quad a decal on the road's ground, and wear.mjs
// decalMaterial draws it: a shape a decal (its edge, its pattern, how see-through) made in the shader
// from the decal's own metres and from noise in world metres, over the decal's colour and alpha.
//
// The quads are the game's own: export-scene runs the game's addStreetRepairs and takes its wear mesh.
// RealityKit on visionOS has no custom shaders, so that shader is run here, texel by texel, over each
// decal's own patch of one atlas: a colour picture (sRGB, no alpha) and an opacity picture (grey),
// each decal at its own place in the world (its noise is the world's, so no two patches are alike).
//
// What a picture cannot carry: the shader's `fwidth` softening (a texel's width here, so the edges are
// as soft as the patch's texels; the GPU's mip filtering softens them further away), and the GPU's own
// `sin` (the hash below runs in floats as GLSL does, but no two GPUs agree on `sin` of large numbers:
// the pattern is the game's in kind, not texel for texel).
export const ROAD_WEAR_SOURCE = 'waterfront/street-repairs (paint.mjs roadWear, index.js decalMesh, wear.mjs decalMaterial)';
/** index.js addStreetRepairs: `decalMesh(wear, road, 0.2705)`, the wear mesh's name and its material's. */
export const WEAR_LIFT = 0.2705;
export const WEAR_MESH = /road wear/;
export const WEAR_MATERIAL = 'fc:road-wear';
export const WEAR_SHAPES = Object.freeze(['patch', 'manhole', 'drain', 'oil', 'faded']);
/**
 * Metres a texel by shape, fine enough for each shape's smallest feature: a patch's ragged edge
 * (noise at 1/7 m), a manhole's studs (a 1/9 m grid), a drain's slots (9 across 0.44 m), an oil
 * line's mottle (noise at 1/4 m, the line soft across), the faded bars' wear (noise at 1/11 m).
 */
export const WEAR_TEXEL = Object.freeze([0.04, 0.01, 0.01, 0.08, 0.02]);
/** wear.mjs decalMaterial: its roughness, and `srMetal` by shape; the atlas's width and the empty texels round each patch. */
export const WEAR_LOOK = Object.freeze({ roughness: 0.86, metal: Object.freeze([0, 0.55, 0.45, 0, 0]), atlasWidth: 2048, gutter: 2 });

// GLSL's float arithmetic for the hash, as on the GPU (each step rounded to a float).
const f = Math.fround;
const fract = (x) => f(x - Math.floor(x));
/** wear.mjs NOISE srHash: `fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453)`. */
const srHash = (x, y) => fract(f(f(Math.sin(f(f(x * f(127.1)) + f(y * f(311.7))))) * f(43758.5453)));
/** wear.mjs NOISE srNoise: value noise on whole cells, smoothstepped. */
export function srNoise(px, py) {
  const ix = Math.floor(px), iy = Math.floor(py);
  let fx = px - ix, fy = py - iy;
  fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
  const a = srHash(ix, iy), b = srHash(ix + 1, iy), c = srHash(ix, iy + 1), d = srHash(ix + 1, iy + 1);
  return (a + (b - a) * fx) + ((c + (d - c) * fx) - (a + (b - a) * fx)) * fy;
}
/** GLSL smoothstep as the GPUs compute it (also with the edges reversed, as the manhole's studs use it). */
const smoothstep = (e0, e1, x) => { const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };
const mix = (a, b, t) => a + (b - a) * t;
const step = (edge, x) => (x < edge ? 0 : 1);

/**
 * wear.mjs decalMaterial's shader at one point of a decal (`shape`, `half`, and `at(u, v)`: the world
 * x, z there): `u`, `v` its uv (metres from the decal's centre, across and along), `aa` the shader's
 * `fwidth` (metres a texel here). Returns what the shader multiplies the decal's colour by (`k`) and
 * its alpha by (`a`), and its metal.
 */
export function wearTexel(d, u, v, aa) {
  const [hx, hy] = d.half, [wx, wz] = d.at(u, v);
  const ex = hx - Math.abs(u), ey = hy - Math.abs(v), e = Math.min(ex, ey);
  aa = Math.max(aa, 1e-4);
  let a = 1, k = 1, metal = 0;
  if (d.shape < 0.5) {
    const rag = srNoise(wx * 2.3, wz * 2.3) * 0.35 + srNoise(wx * 7, wz * 7) * 0.12;
    const dd = e - rag * Math.min(hx, hy) * 0.6;
    a = smoothstep(0, 0.06 + aa, dd);
    k = 0.85 + 0.3 * srNoise(wx * 3.1, wz * 3.1) + 0.08 * srNoise(wx * 19, wz * 19);
  } else if (d.shape < 1.5) {
    const r = Math.hypot(u, v) / hx;
    a = 1 - smoothstep(1 - (aa / hx) * 2, 1, r);
    const rim = smoothstep(0.84, 0.88, r);
    const gx = fract(u * 9) - 0.5, gy = fract(v * 9) - 0.5;
    const stud = smoothstep(0.18, 0.12, Math.hypot(gx, gy)) * (1 - rim);
    k = mix(0.75 + 0.5 * stud, 1.45, rim) * (0.85 + 0.3 * srNoise(wx * 11, wz * 11));
    metal = 0.55;
  } else if (d.shape < 2.5) {
    const frame = step(e, 0.05);
    const slot = step(0.45, fract((u / (2 * hx)) * 9));
    k = mix(mix(1.4, 0.25, slot), 1.6, frame);
    a = smoothstep(0, aa, e);
    metal = 0.45;
  } else if (d.shape < 3.5) {
    const across = Math.abs(u) / hx;
    a = (1 - smoothstep(0.2, 1, across)) * (0.45 + 0.55 * srNoise((wx + wz) * 0.35, (wx - wz) * 0.35));
    a *= 0.6 + 0.4 * srNoise(wx * 4, wz * 4);
  } else {
    a = smoothstep(0, 0.03 + aa, e) * smoothstep(0.35, 0.75, srNoise(wx * 3.3, wz * 3.3) * 0.7 + srNoise(wx * 11, wz * 11) * 0.3);
  }
  return { k, a, metal };
}

/** A linear colour channel as an sRGB byte. */
export const srgbByte = (c) => { const x = Math.min(1, Math.max(0, c)); return Math.round((x <= 0.0031308 ? x * 12.92 : 1.055 * x ** (1 / 2.4) - 0.055) * 255); };

/**
 * The decals of the game's wear mesh (index.js decalMesh's geometry: four corners a decal, uv in the
 * decal's metres, `decalHalf`, `decalShape`, colour with alpha), each read back as the shader sees it.
 */
export function wearDecals(geometry) {
  const pos = geometry.getAttribute('position'), uv = geometry.getAttribute('uv'), col = geometry.getAttribute('color');
  const half = geometry.getAttribute('decalHalf'), shape = geometry.getAttribute('decalShape'), index = geometry.getIndex();
  const out = [];
  for (let q = 0; q < pos.count / 4; q++) {
    const v0 = q * 4, hx = half.getX(v0), hy = half.getY(v0);
    const corner = (k) => [pos.getX(v0 + k), pos.getY(v0 + k), pos.getZ(v0 + k)];
    const P = [0, 1, 2, 3].map(corner);
    // (decalMesh's corners run (-1,-1), (1,-1), (1,1), (-1,1) in uv; the world is affine in uv over a quad)
    const [p0, p1, p3] = [P[0], P[1], P[3]];
    const at = (u, v) => {
      const s = (u + hx) / (2 * hx), t = (v + hy) / (2 * hy);
      return [p0[0] + (p1[0] - p0[0]) * s + (p3[0] - p0[0]) * t, p0[2] + (p1[2] - p0[2]) * s + (p3[2] - p0[2]) * t];
    };
    out.push({
      shape: Math.round(shape.getX(v0)), half: [hx, hy], at, corners: P, uv: [0, 1, 2, 3].map((k) => [uv.getX(v0 + k), uv.getY(v0 + k)]),
      colour: [col.getX(v0), col.getY(v0), col.getZ(v0)], alpha: col.getW(v0),
      centre: [(P[0][0] + P[2][0]) / 2, (P[0][2] + P[2][2]) / 2],
      indices: Array.from({ length: 6 }, (_, k) => index.getX(q * 6 + k) - v0),
    });
  }
  return out;
}

/**
 * Places patches (`{ i, w, h }` in texels) on shelves of an atlas `W` texels wide, tallest first, each
 * with `G` empty texels round it: sets each one's `x`, `y` (its first texel) and returns the atlas's
 * height (a whole number of 4 texels).
 */
export function shelfPack(rects, W, G) {
  const order = [...rects].sort((a, b) => b.h - a.h || a.i - b.i);
  let x = 0, y = 0, shelf = 0;
  for (const r of order) {
    const w = r.w + 2 * G, h = r.h + 2 * G;
    if (w > W) throw new Error(`a patch ${w} texels wide does not fit the atlas`);
    if (x + w > W) { y += shelf; x = 0; shelf = 0; }
    r.x = x + G; r.y = y + G; x += w; shelf = Math.max(shelf, h);
  }
  return Math.ceil((y + shelf) / 4) * 4;
}

/**
 * The game's wear mesh baked: `geometry` its geometry, `keep(x, z)` whether a decal (by its centre) is
 * drawn. Returns the atlas (`width`, `height`, `colour` RGB bytes, `opacity` grey bytes, rows top
 * first), the quads by material kind (`plain`, `manhole`, `drain`: the shader's metal by shape) with
 * the game's corners and winding and uvs into the atlas (origin bottom-left), and counts.
 */
export function bakeRoadWear(geometry, keep = () => true) {
  const decals = wearDecals(geometry).filter((d) => keep(d.centre[0], d.centre[1]));
  const { atlasWidth: W, gutter: G } = WEAR_LOOK;
  // Each decal's patch: across (u) by along (v), in texels of its shape's size.
  const rects = decals.map((d, i) => {
    const s = WEAR_TEXEL[d.shape];
    return { i, w: Math.max(2, Math.ceil((2 * d.half[0]) / s)), h: Math.max(2, Math.ceil((2 * d.half[1]) / s)) };
  });
  const H = shelfPack(rects, W, G);
  const colour = new Uint8Array(W * H * 3), opacity = new Uint8Array(W * H);
  const parts = { plain: [], manhole: [], drain: [] };
  const counts = Object.fromEntries(WEAR_SHAPES.map((s) => [s, 0]));
  for (const r of rects) {
    const d = decals[r.i], [hx, hy] = d.half, s = WEAR_TEXEL[d.shape], [cr, cg, cb] = d.colour;
    const du = (2 * hx) / r.w, dv = (2 * hy) / r.h;
    for (let j = 0; j < r.h; j++) for (let i = 0; i < r.w; i++) {
      const t = wearTexel(d, -hx + (i + 0.5) * du, -hy + (j + 0.5) * dv, s);
      const p = (r.y + j) * W + r.x + i;
      colour[p * 3] = srgbByte(cr * t.k); colour[p * 3 + 1] = srgbByte(cg * t.k); colour[p * 3 + 2] = srgbByte(cb * t.k);
      opacity[p] = Math.round(Math.min(1, Math.max(0, d.alpha * t.a)) * 255);
    }
    // (the gutter takes the edge's colour, so the filtering at an edge keeps it; its opacity stays none)
    for (let j = -G; j < r.h + G; j++) for (let i = -G; i < r.w + G; i++) {
      if (i >= 0 && i < r.w && j >= 0 && j < r.h) continue;
      const from = (r.y + Math.min(r.h - 1, Math.max(0, j))) * W + r.x + Math.min(r.w - 1, Math.max(0, i)), to = (r.y + j) * W + r.x + i;
      colour[to * 3] = colour[from * 3]; colour[to * 3 + 1] = colour[from * 3 + 1]; colour[to * 3 + 2] = colour[from * 3 + 2];
    }
    // The game's corners and winding; each corner's uv (+-half) at its patch's edge.
    const kind = d.shape === 1 ? 'manhole' : d.shape === 2 ? 'drain' : 'plain';
    const positions = d.corners.flat();
    const uvs = d.uv.flatMap(([u, v]) => [(r.x + ((u / hx + 1) / 2) * r.w) / W, 1 - (r.y + ((v / hy + 1) / 2) * r.h) / H]);
    parts[kind].push({ positions, uvs, indices: d.indices, decal: d, rect: { x: r.x, y: r.y, w: r.w, h: r.h } });
    counts[WEAR_SHAPES[d.shape]]++;
  }
  return { width: W, height: H, colour, opacity, parts, counts, decals: decals.length };
}
