// The double yellow the web game paints down the middle of its middling road ribbons from a little
// way off (waterfront/city-air/shaders.js ROAD_AIR, laid into the tile roads' shader by
// city-air/index.js): the two lines as see-through bands over each such ribbon's middle, whose
// picture holds nothing but the fade-in with distance, in its own mip levels.
//
// The game's shader, per pixel of a ribbon with kerb-to-kerb uvs (u 0 at one kerb to 1 at the
// other, v metres along): `widthM` is the ribbon's width (metres per unit of u, from the screen
// derivatives: constant over a triangle), `acrossM = (u - .5) * widthM`, and two lines from .04 to
// .15 m either side of the middle are filtered over the pixel's own width (at least 2 cm), on
// ribbons from 8.5 to 15.5 m wide and from 9 m along; then times smoothstep(.1, .22, px) * .85,
// where px is the pixel's footprint on the ground in metres (the longer of its two sides), and
// mixed in the albedo toward (.62, .42, .07) linear. So it is nothing near the eye and the lines'
// share of their pixel far off.
//
// Here: each line is a band of its own, cut from the ribbon's own triangles in their uvs (so it
// lies in their planes) and lifted a little, so its edges are geometry and a far pixel's share of
// it is the multisampled coverage, as the game's filtered coverage. The bands' picture holds the
// fade alone: `YELLOW_TEX.ppm` texels a metre across and along, and level L (a texel footprint of
// 2^L / ppm metres, as a GPU picks it from the pixel's footprint) is .85 smoothstep(.1, .22,
// 2^L / ppm) all over: 0 at levels 0 and 1, so near the cab there is no yellow, as in the game.
export const ROAD_AIR_SOURCE = 'waterfront/city-air/shaders.js';

export const AIR_YELLOW = Object.freeze({
  /** the ribbons it paints: widthM in [from, to), from `alongFrom` metres along */
  width: Object.freeze([8.5, 15.5]), alongFrom: 9.0,
  /** the two lines, metres either side of the ribbon's middle */
  lines: Object.freeze([Object.freeze([-0.15, -0.04]), Object.freeze([0.04, 0.15])]),
  /** the pixel's own filter width at least this (fm) */
  filterM: 0.02,
  /** smoothstep(px from, px to), times strength */
  px: Object.freeze([0.1, 0.22]), strength: 0.85,
  /** linear */
  colour: Object.freeze([0.62, 0.42, 0.07]),
  /** the shader's widthM clamp */
  clampM: Object.freeze([4.0, 60.0]),
});

/** The bands' picture: `ppm` texels a metre across and along, `alongM` long and `width` texels across (a band is narrower). */
export const YELLOW_TEX = Object.freeze({ width: 4, alongM: 4, ppm: 32 });
/** How far over its ribbon a band lies (under the junction patches' 5 cm and the lane paint's 13 cm). */
export const YELLOW_LIFT = 0.02;

const smoothstep = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const byte = (v) => Math.max(0, Math.min(255, Math.round(v * 255)));

/** How much of [a - fm / 2, a + fm / 2] the two lines cover (the game's filtered coverage, clamped to 1). */
export function yellowCover(a, fm, look = AIR_YELLOW) {
  let y = 0;
  for (const [lo, hi] of look.lines) y += Math.max(0, Math.min(1, (Math.min(hi, a + 0.5 * fm) - Math.max(lo, a - 0.5 * fm)) / fm));
  return Math.min(1, y);
}

/** The fade at mip level L: the game's distance factor at that texel footprint, times its strength. */
export function yellowFadeOfLevel(L, look = AIR_YELLOW, tex = YELLOW_TEX) {
  return smoothstep(look.px[0], look.px[1], (2 ** L) / tex.ppm) * look.strength;
}

/**
 * The bands' opacity, every level: [{ level, width, height, fade, grey }] from 0 to the last (1 by 1),
 * each level the fade at its texel footprint all over.
 */
export function yellowPictures(look = AIR_YELLOW, tex = YELLOW_TEX) {
  const W = tex.width, H = Math.round(tex.alongM * tex.ppm);
  if ((W & (W - 1)) || (H & (H - 1))) throw new Error(`the yellow bands' picture is ${W} x ${H}: not powers of two`);
  const out = [];
  for (let L = 0; ; L++) {
    const w = Math.max(1, W >> L), h = Math.max(1, H >> L), fade = yellowFadeOfLevel(L, look, tex);
    out.push({ level: L, width: w, height: h, fade, grey: new Uint8Array(w * h).fill(byte(fade)) });
    if (w === 1 && h === 1) break;
  }
  return out;
}

/**
 * Metres per unit of u over a triangle (the shader's widthM: dP = P_u du + P_v dv solved for P_u,
 * here from the triangle's edges instead of a pixel's), clamped as the shader clamps it.
 */
export function ribbonWidth(p, uv, look = AIR_YELLOW) {
  const e1 = [0, 1, 2].map((k) => p[1][k] - p[0][k]), e2 = [0, 1, 2].map((k) => p[2][k] - p[0][k]);
  const d1 = [uv[1][0] - uv[0][0], uv[1][1] - uv[0][1]], d2 = [uv[2][0] - uv[0][0], uv[2][1] - uv[0][1]];
  const det = d1[0] * d2[1] - d2[0] * d1[1];
  const w = Math.abs(det) > 1e-9 ? Math.hypot(...[0, 1, 2].map((k) => (e1[k] * d2[1] - e2[k] * d1[1]) / det)) : 12.0;
  return Math.max(look.clampM[0], Math.min(look.clampM[1], w));
}

/** A convex polygon of { p: [x, y, z], u, v } cut to the side where f(vertex) >= 0 (f affine). */
function cut(poly, f) {
  const out = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length], fa = f(a), fb = f(b);
    if (fa >= 0) out.push(a);
    if ((fa >= 0) !== (fb >= 0)) {
      const t = fa / (fa - fb);
      out.push({ p: a.p.map((c, k) => c + (b.p[k] - c) * t), u: a.u + (b.u - a.u) * t, v: a.v + (b.v - a.v) * t });
    }
  }
  return out;
}

/**
 * The two bands over one road mesh: { positions, normals, uvs, indices, triangles } for the triangles
 * of `indices` whose ribbon the game paints. `pos` x, y, z per vertex (the drawn road's), `uv` u, v
 * per vertex. `keep(x, z)`: false where nothing is to be laid (a junction's patch covers the ribbon there).
 */
export function yellowStrip(pos, uv, indices, { look = AIR_YELLOW, tex = YELLOW_TEX, lift = YELLOW_LIFT, keep = () => true } = {}) {
  const out = { positions: [], normals: [], uvs: [], indices: [], triangles: 0 };
  // (the picture's u: `ppm` texels a metre, as along)
  const uPerM = tex.ppm / tex.width;
  for (let i = 0; i < indices.length; i += 3) {
    const vs = [indices[i], indices[i + 1], indices[i + 2]];
    const p = vs.map((v) => [pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2]]), q = vs.map((v) => [uv[v * 2], uv[v * 2 + 1]]);
    const widthM = ribbonWidth(p, q, look);
    if (!(widthM >= look.width[0] && widthM < look.width[1])) continue;
    // the plane's normal, facing up
    const e1 = [0, 1, 2].map((k) => p[1][k] - p[0][k]), e2 = [0, 1, 2].map((k) => p[2][k] - p[0][k]);
    let n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    const l = Math.hypot(...n) || 1; n = n.map((c) => c / l); if (n[1] < 0) n = n.map((c) => -c);
    for (const [lo, hi] of look.lines) {
      let poly = p.map((c, k) => ({ p: c, u: q[k][0], v: q[k][1] }));
      poly = cut(poly, (a) => a.u - (0.5 + lo / widthM));
      poly = cut(poly, (a) => 0.5 + hi / widthM - a.u);
      poly = cut(poly, (a) => a.v - look.alongFrom);
      if (poly.length < 3) continue;
      // (a sliver left on a cut's line: none of the ribbon under it)
      let area = 0;
      for (let k = 0; k < poly.length; k++) { const a = poly[k], b = poly[(k + 1) % poly.length]; area += a.u * widthM * b.v - b.u * widthM * a.v; }
      if (Math.abs(area) / 2 < 1e-6) continue;
      const cx = poly.reduce((s, a) => s + a.p[0], 0) / poly.length, cz = poly.reduce((s, a) => s + a.p[2], 0) / poly.length;
      if (!keep(cx, cz)) continue;
      const base = out.positions.length / 3;
      for (const a of poly) {
        out.positions.push(a.p[0] + n[0] * lift, a.p[1] + n[1] * lift, a.p[2] + n[2] * lift);
        out.normals.push(...n);
        // across: metres from the band's `lo` edge at the picture's texel rate; along: v metres over its length
        out.uvs.push(((a.u - 0.5) * widthM - lo) * uPerM, a.v / tex.alongM);
      }
      // (a fan, wound as the ribbon's own triangle)
      for (let k = 1; k + 1 < poly.length; k++) out.indices.push(base, base + k, base + k + 1);
      out.triangles += poly.length - 2;
    }
  }
  return out;
}
