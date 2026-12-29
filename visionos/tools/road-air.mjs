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
import { inflateSync } from 'node:zlib';
import { COLLECTOR_RED } from '../../waterfront/city-air/center-line.mjs';

export const ROAD_AIR_SOURCE = 'waterfront/city-air/shaders.js';

export const AIR_YELLOW = Object.freeze({
  /** the ribbons it paints: widthM in [from, to), from `alongFrom` metres along (13.8 and 14.7 m ribbons are all one-way) */
  width: Object.freeze([8.5, 12.6]), alongFrom: 9.0,
  /** and only a two-way collector's or an arterial's: its gray's red at most `collectorRed` (+ .5) of 255, its alpha (0 on a one-way collector's, center-line.mjs markOneWay) at least `twoWay` */
  collectorRed: COLLECTOR_RED, twoWay: 0.99,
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
 * The two bands over one road mesh: { positions, normals, uvs, indices, triangles, pieces } for the
 * triangles of `indices` whose ribbon the game paints. `pos` x, y, z per vertex (the drawn road's), `uv`
 * u, v per vertex. `keep(x, z)`: false where nothing is to be laid (a junction's patch covers the ribbon
 * there). Each ribbon triangle's piece of a band is cut in its own plane; pieces that meet edge to
 * edge are then joined where the road under them is flat to `mergeM` (`mergeBands`), so a straight,
 * even run of road takes a few long quads instead of a few triangles a triangle of the road.
 */
export function yellowStrip(pos, uv, indices, { look = AIR_YELLOW, tex = YELLOW_TEX, lift = YELLOW_LIFT, keep = () => true, mergeM = YELLOW_MERGE_M, bendM = YELLOW_BEND_M, why = null, colour = null } = {}) {
  const pieces = [];
  // (the picture's u: `ppm` texels a metre, as along)
  const uPerM = tex.ppm / tex.width;
  for (let i = 0; i < indices.length; i += 3) {
    const vs = [indices[i], indices[i + 1], indices[i + 2]];
    const p = vs.map((v) => [pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2]]), q = vs.map((v) => [uv[v * 2], uv[v * 2 + 1]]);
    const widthM = ribbonWidth(p, q, look);
    if (!(widthM >= look.width[0] && widthM < look.width[1])) continue;
    // (`lane *= step( vColor.r, (COLLECTOR_RED + .5) / 255 ) * step( .99, vColor.a )`, read at the
    // triangle's middle: `colour(v)` is a vertex's [red, alpha] as the shader has them)
    if (colour) {
      let r = 0, a = 0;
      for (const v of vs) { const c = colour(v); r += c[0] / 3; a += c[1] / 3; }
      if (!(r <= (look.collectorRed + 0.5) / 255 && a >= look.twoWay)) continue;
    }
    // the plane's normal, facing up
    const e1 = [0, 1, 2].map((k) => p[1][k] - p[0][k]), e2 = [0, 1, 2].map((k) => p[2][k] - p[0][k]);
    let n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    const l = Math.hypot(...n) || 1; n = n.map((c) => c / l); if (n[1] < 0) n = n.map((c) => -c);
    look.lines.forEach(([lo, hi], line) => {
      let poly = p.map((c, k) => ({ p: c, u: q[k][0], v: q[k][1] }));
      poly = cut(poly, (a) => a.u - (0.5 + lo / widthM));
      poly = cut(poly, (a) => 0.5 + hi / widthM - a.u);
      poly = cut(poly, (a) => a.v - look.alongFrom);
      if (poly.length < 3) return;
      // (a sliver left on a cut's line: none of the ribbon under it)
      let area = 0;
      for (let k = 0; k < poly.length; k++) { const a = poly[k], b = poly[(k + 1) % poly.length]; area += a.u * widthM * b.v - b.u * widthM * a.v; }
      if (Math.abs(area) / 2 < 1e-6) return;
      const cx = poly.reduce((s, a) => s + a.p[0], 0) / poly.length, cz = poly.reduce((s, a) => s + a.p[2], 0) / poly.length;
      if (!keep(cx, cz)) return;
      pieces.push({
        line, n,
        // across: metres from the band's `lo` edge at the picture's texel rate; along: v metres over its length
        verts: poly.map((a) => ({ p: a.p, uv: [((a.u - 0.5) * widthM - lo) * uPerM, a.v / tex.alongM] })),
      });
    });
  }
  const joined = mergeM > 0 ? mergeBands(pieces, { tolM: mergeM, bendM, why }) : pieces;
  const out = { positions: [], normals: [], uvs: [], indices: [], triangles: 0, pieces: pieces.length };
  for (const { verts, n } of joined) {
    const base = out.positions.length / 3;
    // (lifted off the road along the piece's own normal, once joined: corners shared on the road stay shared)
    for (const v of verts) { out.positions.push(...v.p.map((c, k) => c + n[k] * lift)); out.normals.push(...n); out.uvs.push(...v.uv); }
    // (a fan, wound as the ribbon's own triangles)
    for (let k = 1; k + 1 < verts.length; k++) out.indices.push(base, base + k, base + k + 1);
    out.triangles += verts.length - 2;
  }
  return out;
}

/** How far the road under a joined piece of a band may stand off its plane (and a dropped corner off its edge). */
export const YELLOW_MERGE_M = 0.003;
/** How far a band's edge may stray where a joined piece drops a corner (a road that bends or a ribbon cut unevenly). */
export const YELLOW_BEND_M = 0.01;
/** The longest a joined piece may grow (its box's diagonal), so each stays local to the road it lies on. */
export const YELLOW_MERGE_SPAN_M = 60;

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const crossOf = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dotOf = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
/** Distance from c to the segment a b. */
function offSegment(c, a, b) {
  const ab = sub(b, a), t = Math.max(0, Math.min(1, dotOf(sub(c, a), ab) / (dotOf(ab, ab) || 1)));
  return Math.hypot(...sub(c, [a[0] + ab[0] * t, a[1] + ab[1] * t, a[2] + ab[2] * t]));
}
/** A polygon's normal (Newell's), unit, and its corners' middle. */
function planeOf(verts) {
  const n = [0, 0, 0], m = [0, 0, 0];
  verts.forEach(({ p: a }, k) => {
    const b = verts[(k + 1) % verts.length].p;
    n[0] += (a[1] - b[1]) * (a[2] + b[2]); n[1] += (a[2] - b[2]) * (a[0] + b[0]); n[2] += (a[0] - b[0]) * (a[1] + b[1]);
    for (let i = 0; i < 3; i++) m[i] += a[i] / verts.length;
  });
  const l = Math.hypot(...n) || 1;
  return { n: n.map((c) => c / l), m };
}

/**
 * Pieces of the bands joined where they meet edge to edge ([{ line, n, verts: [{ p, uv }] }], each
 * convex and wound alike): two pieces of the same line sharing an edge become one where the result is
 * convex once corners within `bendM` of the line through their neighbours are dropped, every corner of
 * every piece it was made of lies within `tolM` of its plane (so the road under it does too: the
 * road is flat between those corners), and it spans at most `spanM`. Returns the joined pieces.
 */
export function mergeBands(pieces, { tolM = YELLOW_MERGE_M, bendM = YELLOW_BEND_M, spanM = YELLOW_MERGE_SPAN_M, why = null } = {}) {
  const no = (reason) => { if (why) why[reason] = (why[reason] ?? 0) + 1; return null; };
  // (corners a millimetre apart are one: two triangles cut their shared edge in their own order)
  const key = (p) => `${Math.round(p[0] * 1e3)},${Math.round(p[1] * 1e3)},${Math.round(p[2] * 1e3)}`;
  const live = pieces.map((piece) => ({ ...piece, support: piece.verts.map((v) => v.p), alive: true }));
  const edges = new Map();
  const enter = (id) => {
    const { line, verts } = live[id];
    verts.forEach((a, k) => edges.set(`${line}|${key(a.p)}|${key(verts[(k + 1) % verts.length].p)}`, id));
  };
  live.forEach((_, id) => enter(id));
  const join = (A, i, B) => {
    const a = A.verts, b = B.verts, na = a.length, nb = b.length;
    const from = key(a[(i + 1) % na].p), to = key(a[i].p);
    const j = b.findIndex((v, k) => key(v.p) === from && key(b[(k + 1) % nb].p) === to);
    if (j < 0) return no('edge');
    let verts = [];
    for (let k = 1; k <= na; k++) verts.push(a[(i + k) % na]);
    for (let k = 2; k < nb; k++) verts.push(b[(j + k) % nb]);
    // (drop a corner on the line through its neighbours, to within bendM, until none is left: the
    // plane's test below holds every corner, dropped or not, to tolM off it)
    for (let dropped = true; dropped && verts.length > 3;) {
      dropped = false;
      for (let k = 0; k < verts.length && verts.length > 3; k++) {
        const prev = verts[(k + verts.length - 1) % verts.length].p, next = verts[(k + 1) % verts.length].p;
        if (offSegment(verts[k].p, prev, next) < bendM) { verts.splice(k, 1); dropped = true; k--; }
      }
    }
    const { n, m } = planeOf(verts);
    if (dotOf(n, A.n) <= 0) return no('turned');
    for (let k = 0; k < verts.length; k++) {
      const prev = verts[(k + verts.length - 1) % verts.length].p, next = verts[(k + 1) % verts.length].p;
      if (dotOf(crossOf(sub(verts[k].p, prev), sub(next, verts[k].p)), n) < 0) return no('concave');
    }
    const support = [...A.support, ...B.support];
    if (support.some((p) => Math.abs(dotOf(sub(p, m), n)) > tolM)) return no('uneven');
    const lo = [0, 1, 2].map((c) => Math.min(...support.map((p) => p[c]))), hi = [0, 1, 2].map((c) => Math.max(...support.map((p) => p[c])));
    if (Math.hypot(...sub(hi, lo)) > spanM) return no('long');
    return { line: A.line, n: n[1] < 0 ? n.map((c) => -c) : n, verts, support, alive: true };
  };
  const queue = live.map((_, id) => id);
  while (queue.length) {
    const id = queue.pop(), A = live[id];
    if (!A.alive) continue;
    for (let i = 0; i < A.verts.length; i++) {
      const other = edges.get(`${A.line}|${key(A.verts[(i + 1) % A.verts.length].p)}|${key(A.verts[i].p)}`);
      if (other === undefined || other === id || !live[other].alive) continue;
      const C = join(A, i, live[other]);
      if (!C) continue;
      A.alive = false; live[other].alive = false;
      live.push(C); enter(live.length - 1); queue.push(live.length - 1);
      break;
    }
  }
  return live.filter((piece) => piece.alive).map(({ line, n, verts }) => ({ line, n, verts }));
}

// The same shader darkens the far asphalt of those ribbons (every one with kerb-to-kerb uvs, the
// tile roads' `roadUv` material; not the junction patches, the roads without uvs or the freeways):
// times 1 - .24 smoothstep(.05, .45, px) asphalt, where asphalt = 1 - smoothstep(.2, .45, lum) of
// the pixel's colour (1 on every scanned road colour: its brightest texel is under .2). Here: the
// road's own colour picture (the asphalt scan, 3 m a repeat) gets its own mip levels, each the
// plain level (box-averaged in linear light, as a GPU makes an sRGB picture's) times that darkening
// at the footprint the level is read at. A road is read with anisotropic filtering (`ROAD_ANISOTROPY`
// samples along a far pixel's long side), so the level a far pixel reads is the one whose texel is
// its long side over that many: level L stands for px = texel 2^L ROAD_ANISOTROPY. (Close by, where a
// pixel's sides differ less, the level is read sooner, but the darkening there is all but nothing.)
export const AIR_DARK = Object.freeze({
  /** smoothstep(px from, px to), times strength */
  px: Object.freeze([0.05, 0.45]), strength: 0.24,
  /** the asphalt share: 1 - smoothstep(lum from, lum to) of the brightest channel */
  lum: Object.freeze([0.2, 0.45]),
});
/** FCMeshBuilder.Options.anisotropy: the most samples the GPU takes along a pixel's long side on a road. */
export const ROAD_ANISOTROPY = 8;

/** How much darker level L of a picture with texels `texelM` metres across reads (0 to .24 times the asphalt share). */
export function darkOfLevel(L, texelM, { look = AIR_DARK, anisotropy = ROAD_ANISOTROPY, share = 1 } = {}) {
  return look.strength * share * smoothstep(look.px[0], look.px[1], texelM * 2 ** L * anisotropy);
}

/** The shader's asphalt share of a colour (linear; its brightest channel). */
export function asphaltShare(rgb, look = AIR_DARK) {
  return 1 - smoothstep(look.lum[0], look.lum[1], Math.max(...rgb));
}

const toLinear = (v) => { const c = v / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
const toSRGB = (v) => byte(v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);

/**
 * A colour picture's mip levels from 1 to the last (1 by 1): [{ level, width, height, dark, rgb }],
 * each the plain level (2 by 2 texels averaged in linear light from the one before) darkened by
 * `darkOfLevel`, as sRGB bytes. `rgb`: the picture's sRGB bytes, 3 a texel, rows as stored.
 */
export function darkPictures(rgb, width, height, texelM, options = {}) {
  if ((width & (width - 1)) || (height & (height - 1))) throw new Error(`a ${width} x ${height} picture: not powers of two`);
  const lut = Float64Array.from({ length: 256 }, (_, v) => toLinear(v));
  let w = width, h = height, lin = Float64Array.from(rgb, (v) => lut[v]);
  const out = [];
  for (let L = 1; w > 1 || h > 1; L++) {
    const nw = Math.max(1, w >> 1), nh = Math.max(1, h >> 1), sx = w / nw, sy = h / nh, next = new Float64Array(nw * nh * 3);
    for (let y = 0; y < nh; y++) for (let x = 0; x < nw; x++) for (let c = 0; c < 3; c++) {
      let sum = 0;
      for (let j = 0; j < sy; j++) for (let i = 0; i < sx; i++) sum += lin[((y * sy + j) * w + x * sx + i) * 3 + c];
      next[(y * nw + x) * 3 + c] = sum / (sx * sy);
    }
    const dark = darkOfLevel(L, texelM, options), level = new Uint8Array(nw * nh * 3);
    for (let i = 0; i < level.length; i++) level[i] = toSRGB(next[i] * (1 - dark));
    out.push({ level: L, width: nw, height: nh, dark, rgb: level });
    w = nw; h = nh; lin = next;
  }
  return out;
}

/** A PNG's pixels (8-bit grey, RGB or RGBA, any row filter, not interlaced): { width, height, channels, px }. */
export function readPNG(bytes) {
  const width = bytes.readUInt32BE(16), height = bytes.readUInt32BE(20), channels = { 0: 1, 2: 3, 6: 4 }[bytes[25]];
  if (bytes[24] !== 8 || !channels || bytes[28] !== 0) throw new Error('only 8-bit, non-interlaced grey, RGB or RGBA PNGs');
  const chunks = [];
  for (let at = 8; at < bytes.length;) {
    const length = bytes.readUInt32BE(at), type = bytes.toString('ascii', at + 4, at + 8);
    if (type === 'IDAT') chunks.push(bytes.subarray(at + 8, at + 8 + length));
    at += 12 + length;
  }
  const raw = inflateSync(Buffer.concat(chunks)), stride = width * channels, px = new Uint8Array(stride * height);
  for (let y = 0; y < height; y++) {
    const type = raw[y * (stride + 1)];
    for (let i = 0; i < stride; i++) {
      const x = raw[y * (stride + 1) + 1 + i], a = i >= channels ? px[y * stride + i - channels] : 0, b = y > 0 ? px[(y - 1) * stride + i] : 0;
      const c = i >= channels && y > 0 ? px[(y - 1) * stride + i - channels] : 0;
      const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
      const predict = [0, a, b, (a + b) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? b : c][type];
      px[y * stride + i] = (x + predict) & 255;
    }
  }
  return { width, height, channels, px };
}
