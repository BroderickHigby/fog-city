// The asphalt's saw-cut repair patches as the web game draws them near the eye.
//
// The game's road shader (waterfront/city/asphalt-wear.mjs installAsphaltWear, on city/surface.js's
// road, roadUv and freewayUv materials: the tile roads, the junction patches and the freeways) darkens
// the asphalt's albedo close to the camera: in most 10 m squares of the world (`cell = floor(xz / 10)`,
// `fcRand(cell + 17) > .24`) a rectangle with cut corners, skewed along the waterfront or the city grid,
// its edge wobbling with the road's grain noise (`fcG`), filled 13 to 35% darker and sealed round its
// edge by a darker line; all of it times `1 - smoothstep(.055, .16, px)`, where px is the pixel's
// footprint on the ground in metres (its longer side), so it is gone a few metres off. Only on flat
// asphalt: the vertex colour's brightest channel under .08 and its channels within .015 of each other.
//
// RealityKit on visionOS has no custom shaders, so each patch is drawn here as see-through black over
// the road: a fill and a ring round its edge, cut from the road's own triangles (so it lies in their
// planes), on the top surface where two roads overlap. The ring holds the edge: its picture is the
// shader's darkening across the edge (the fill ramping out over the shader's `aa`, the seal line), one
// texel every `PATCH_LOOK.texelM` metres across the ring, and the fill's picture is that picture's
// inside end (the same picture, its first column). Each mip level is the shader at that level's texel
// footprint (`aa` and both fades read at it), and an opacity picture with its own levels is read by the
// larger of a pixel's two spans (FCMeshRealityKit: no anisotropy), as the shader's px: so the patches
// fade out at the headset's own pixel size as the game's do at the screen's. The fill's darkening
// (`.24 + offset.y * .11` a patch) is held in `PATCH_LOOK.darkLevels` steps, a material and picture each.
//
// Not carried: the shader's fine grain on the edge (`fcFine`, 48 a metre, seen only within a few
// metres), the seal's strength along the edge (`.19 + .28 fcG`: its mean here), the age tone (a +-20%
// drift of the asphalt's colour every ten-odd metres), the wheel polish along the lanes, and the road's
// own grain and cracks (src/render/materials.ts patchGrainShader).
export const ROAD_PATCH_SOURCE = 'waterfront/city/asphalt-wear.mjs installAsphaltWear (with src/render/materials.ts GRAIN_PARS and patchGrainShader(0.10, 0.35, true))';

/** The game's shader, number for number (drift-guard.spec-node.mjs pins its lines). */
export const PATCH = Object.freeze({
  cellM: 10, seedFrom: 0.24, skewFrom: 0.61, swapBelow: -0.48,
  /** halfSize = base + spread * fract(seed * mul) */
  halfBase: Object.freeze([0.34, 0.85]), halfSpread: Object.freeze([1.26, 2.7]), halfMul: Object.freeze([17.3, 43.7]),
  /** the centre is offset by offset * (inset - length(halfSize)) from the cell's middle */
  inset: 4.6,
  axes: Object.freeze({ skew: Object.freeze([0.766, -0.643]), grid: Object.freeze([0.987, 0.161]) }),
  /** edge = max(max(q.x, q.y), (q.x + q.y) * corner[0] + corner[1]) */
  corner: Object.freeze([0.707, 0.08]),
  /** edge += (fcG - .5) * wobble */
  wobble: 0.16,
  /** the fill: tone *= 1 - fill * (dark[0] + offset.y * dark[1]) */
  dark: Object.freeze([0.24, 0.11]),
  /** aa = aa[0] + aa[1] * px */
  aa: Object.freeze([0.012, 0.65]),
  /** seal = (1 - smoothstep(line[0], line[1] + aa, |edge|)) * (1 - smoothstep(near[0], near[1], px)); tone *= 1 - seal * (dark[0] + dark[1] * fcG) */
  seal: Object.freeze({ line: Object.freeze([0.018, 0.05]), near: Object.freeze([0.025, 0.11]), dark: Object.freeze([0.19, 0.28]) }),
  /** fcWear = 1 - smoothstep(wear[0], wear[1], px) */
  wear: Object.freeze([0.055, 0.16]),
  /** the road's grain: fcG = fcN(xz * grain[0]) * .6 + fcN(xz * grain[1]) * .4 (patchGrainShader(0.10, 0.35, true)) */
  grain: Object.freeze([0.35, 2.555]), grainMix: Object.freeze([0.6, 0.4]),
  /** which pixels: top < asphalt.top, range < asphalt.range, face.y^2 > asphalt.flat |face|^2 */
  asphalt: Object.freeze({ top: 0.08, range: 0.015, flat: 0.75 }),
});

/**
 * How the patches are drawn here. `texelM` metres a texel across the ring (`size` texels over its
 * width of 2 `ringM`, the edge in the middle); `stepM` metres between the outline's points; `liftM`
 * over the road (under the paint and the far yellow); `reachM`: patches only in cells within this of
 * the course and the park ride (the rest of the slice is seldom within the few metres they show at);
 * `darkLevels` steps of the fill's darkening; `overM`: a road over another by more than this is a
 * bridge over it, not the same surface; `roughness`: the road wear's (road-wear.mjs WEAR_LOOK).
 */
export const PATCH_LOOK = Object.freeze({ texelM: 0.02, size: 16, ringM: 0.16, stepM: 0.3, liftM: 0.004, reachM: 30, darkLevels: 5, overM: 0.5, roughness: 0.86 });

// GLSL's float arithmetic, each step rounded to a float as on the GPU (no fused multiply-adds).
const f = Math.fround;
const fract = (x) => f(x - Math.floor(x));
const F = { a: f(123.34), b: f(456.21), c: f(45.32) };
/** GRAIN_PARS fcRand: `p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y);` */
export function fcRand(x, y) {
  let px = fract(f(f(x) * F.a)), py = fract(f(f(y) * F.b));
  const d = f(f(px * f(px + F.c)) + f(py * f(py + F.c)));
  px = f(px + d); py = f(py + d);
  return fract(f(px * py));
}
/** GRAIN_PARS fcN: value noise of fcRand on whole cells, smoothstepped. */
export function fcN(x, y) {
  x = f(x); y = f(y);
  const ix = Math.floor(x), iy = Math.floor(y), fx = f(x - ix), fy = f(y - iy);
  const ux = f(f(fx * fx) * f(3 - f(2 * fx))), uy = f(f(fy * fy) * f(3 - f(2 * fy)));
  const mix = (a, b, t) => f(a + f(f(b - a) * t));
  return mix(mix(fcRand(ix, iy), fcRand(ix + 1, iy), ux), mix(fcRand(ix, iy + 1), fcRand(ix + 1, iy + 1), ux), uy);
}
/** The road's grain at a point of the world (patchGrainShader's fcG on the road). */
export function fcG(x, z, P = PATCH) {
  return f(f(fcN(f(x * f(P.grain[0])), f(z * f(P.grain[0]))) * f(P.grainMix[0])) + f(fcN(f(x * f(P.grain[1])), f(z * f(P.grain[1]))) * f(P.grainMix[1])));
}
const smoothstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/**
 * The patch of one 10 m cell of the world, or null where the shader cuts none: its centre, its
 * half size along its own two axes (`e1`, `e2`: unit-ish vectors in x, z), and the fill's darkening.
 */
export function patchOf(ci, cj, P = PATCH) {
  const seed = fcRand(ci + 17, cj + 17);
  if (!(seed > P.seedFrom)) return null;
  const hx = f(P.halfBase[0] + f(P.halfSpread[0] * fract(f(seed * f(P.halfMul[0])))));
  const hy = f(P.halfBase[1] + f(P.halfSpread[1] * fract(f(seed * f(P.halfMul[1])))));
  const ox = f(f(fcRand(ci, cj) * 2) - 1), oy = f(f(fcRand(ci - 8, cj - 8) * 2) - 1);
  const shift = f(P.inset - Math.hypot(hx, hy));
  const centre = [ci * P.cellM + P.cellM / 2 + ox * shift, cj * P.cellM + P.cellM / 2 + oy * shift];
  const axis = seed > P.skewFrom ? P.axes.skew : P.axes.grid, across = [-axis[1], axis[0]];
  // (q = abs(vec2(dot(p, axis), dot(p, across))), swapped where offset.x < -.48, less halfSize)
  const swap = ox < P.swapBelow;
  return { cell: [ci, cj], seed, half: [hx, hy], offset: [ox, oy], centre, e1: swap ? across : axis, e2: swap ? axis : across, swap, dark: P.dark[0] + oy * P.dark[1] };
}

/** The shader's `edge` at a point of the world (metres outside the patch's edge; its fine grain left out). */
export function edgeAt(patch, x, z, P = PATCH) {
  const px = x - patch.centre[0], pz = z - patch.centre[1];
  const qx = Math.abs(px * patch.e1[0] + pz * patch.e1[1]) - patch.half[0], qy = Math.abs(px * patch.e2[0] + pz * patch.e2[1]) - patch.half[1];
  return Math.max(Math.max(qx, qy), (qx + qy) * P.corner[0] + P.corner[1]) + (fcG(x, z, P) - 0.5) * P.wobble;
}

/** The cut-cornered rectangle the patch is without its wobble: its corners in the patch's own frame, anticlockwise. */
function octagon(patch, P = PATCH) {
  const [hx, hy] = patch.half, c = P.corner[1] / P.corner[0];
  return [[hx, -hy + c], [hx, hy - c], [hx - c, hy], [-hx + c, hy], [-hx, hy - c], [-hx, -hy + c], [-hx + c, -hy], [hx - c, -hy]];
}

/**
 * Where along the line from (x, z) in direction n the edge first reads `level`, going the way `dir`
 * (+1 outward, -1 inward) up to `reach` metres: { t, e }. Inward on a patch thinner there than the
 * level is deep, its deepest point instead (with the edge it reads there).
 */
function along(patch, x, z, n, level, dir, reach, P) {
  const at = (t) => edgeAt(patch, x + n[0] * t, z + n[1] * t, P);
  const past = (e) => (dir > 0 ? e >= level : e <= level);
  let t0 = 0, e0 = at(0), best = { t: 0, e: e0 };
  if (past(e0)) return { t: 0, e: e0 };
  for (let t1 = 0.01; t1 <= reach + 1e-9; t1 += 0.01) {
    const e1 = at(dir * t1);
    if (past(e1)) {
      let lo = t0, hi = t1;
      for (let k = 0; k < 24; k++) { const mid = (lo + hi) / 2; if (past(at(dir * mid))) hi = mid; else lo = mid; }
      return { t: dir * hi, e: level };
    }
    if (dir < 0 && e1 < best.e) best = { t: dir * t1, e: e1 };
    if (dir < 0 && e1 > best.e + 0.02) break;
    t0 = t1; e0 = e1;
  }
  return dir < 0 ? best : null;
}

/**
 * The patch as triangles on the ground plane: { tris: [{ xz: [[x, z] x 3], uv: [[u, v] x 3] }], points }.
 * The outline's points step `stepM` round the rectangle; at each, along the outline's normal there, the
 * points where the edge reads -ringM and +ringM (the ring's inner and outer sides; where the patch is
 * thinner than that, its deepest point, its u there what the edge reads). The fill is a fan
 * from the centre to the ring's inner side. Ring uvs: u 0 to 1 across (edge -ringM to +ringM), v metres
 * along over the picture's width in metres; fill uvs: metres in x and z over that width, u below 0 so
 * the picture's inside end is read (the picture's levels are then chosen by the pixel's footprint).
 */
export function patchTriangles(patch, look = PATCH_LOOK, P = PATCH) {
  const corners = octagon(patch, P), n8 = corners.length;
  const toWorld = ([s1, s2]) => [patch.centre[0] + s1 * patch.e1[0] + s2 * patch.e2[0], patch.centre[1] + s1 * patch.e1[1] + s2 * patch.e2[1]];
  // (each side's outward normal in the patch's frame; at a corner, the two sides' normals averaged)
  const sideNormal = (a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy); return [dy / l, -dx / l]; };
  const normals = corners.map((c, i) => sideNormal(c, corners[(i + 1) % n8]));
  const samples = [];
  for (let i = 0; i < n8; i++) {
    const a = corners[i], b = corners[(i + 1) % n8], len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const steps = Math.max(1, Math.ceil(len / look.stepM));
    for (let k = 0; k < steps; k++) {
      const t = k / steps, s = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
      let n = normals[i];
      if (k === 0) { const m = normals[(i + n8 - 1) % n8]; const sx = n[0] + m[0], sy = n[1] + m[1], l = Math.hypot(sx, sy); n = [sx / l, sy / l]; }
      samples.push({ s, n, len: t * len, side: i });
    }
  }
  const W = look.ringM, reach = W + 0.4, inner = [], innerU = [], outer = [], vs = [];
  let run = 0, last = null;
  for (const sm of samples) {
    const [x, z] = toWorld(sm.s), nw = [sm.n[0] * patch.e1[0] + sm.n[1] * patch.e2[0], sm.n[0] * patch.e1[1] + sm.n[1] * patch.e2[1]];
    const ti = along(patch, x, z, nw, -W, -1, reach, P), to = along(patch, x, z, nw, W, 1, reach, P);
    if (to === null) throw new Error(`patch ${patch.cell}: the edge never reads ${W} outward at ${x.toFixed(2)}, ${z.toFixed(2)}`);
    if (last) run += Math.hypot(x - last[0], z - last[1]);
    last = [x, z];
    inner.push([x + nw[0] * ti.t, z + nw[1] * ti.t]); innerU.push((ti.e + W) / (2 * W)); outer.push([x + nw[0] * to.t, z + nw[1] * to.t]); vs.push(run);
  }
  const n = inner.length, ringWidth = look.size * look.texelM, tris = [];
  const perimeter = run + Math.hypot(last[0] - toWorld(samples[0].s)[0], last[1] - toWorld(samples[0].s)[1]);
  const fillUv = ([x, z]) => [(x - patch.cell[0] * P.cellM - 2 * P.cellM) / ringWidth, (z - patch.cell[1] * P.cellM) / ringWidth];
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n, vi = vs[i] / ringWidth, vj = (j === 0 ? perimeter : vs[j]) / ringWidth;
    tris.push({ xz: [patch.centre, inner[i], inner[j]], uv: [fillUv(patch.centre), fillUv(inner[i]), fillUv(inner[j])] });
    tris.push({ xz: [inner[i], outer[i], outer[j]], uv: [[innerU[i], vi], [1, vi], [1, vj]] });
    tris.push({ xz: [inner[i], outer[j], inner[j]], uv: [[innerU[i], vi], [1, vj], [innerU[j], vj]] });
  }
  return { tris, points: n, perimeter };
}

/** The fill's darkening steps: the middles of `levels` equal bands over the shader's range. */
export function darkSteps(look = PATCH_LOOK, P = PATCH) {
  const lo = P.dark[0] - P.dark[1], hi = P.dark[0] + P.dark[1], w = (hi - lo) / look.darkLevels;
  return Array.from({ length: look.darkLevels }, (_, k) => lo + w * (k + 0.5));
}
export function darkStep(dark, look = PATCH_LOOK, P = PATCH) {
  const lo = P.dark[0] - P.dark[1], hi = P.dark[0] + P.dark[1];
  return Math.min(look.darkLevels - 1, Math.max(0, Math.floor(((dark - lo) / (hi - lo)) * look.darkLevels)));
}

/**
 * The shader's darkening across the edge at a footprint of `px` metres: at `e` metres outside the
 * edge, for a fill of `dark` (the seal at its mean strength). 0 to 1: what the road's colour loses.
 */
export function darkening(e, px, dark, P = PATCH) {
  const wear = 1 - smoothstep(P.wear[0], P.wear[1], px);
  if (wear <= 0) return 0;
  const aa = P.aa[0] + P.aa[1] * px;
  const fill = 1 - smoothstep(-aa, aa, e);
  const seal = (1 - smoothstep(P.seal.line[0], P.seal.line[1] + aa, Math.abs(e))) * (1 - smoothstep(P.seal.near[0], P.seal.near[1], px));
  const tone = (1 - fill * dark) * (1 - seal * (P.seal.dark[0] + P.seal.dark[1] * 0.5));
  return wear * (1 - tone);
}

/**
 * The ring's picture for a fill of `dark`, every level: [{ level, width, height, px, grey }], level 0
 * `look.size` square; texel k of level L across the ring is the darkening at its middle (edge at
 * -ringM + (k + .5) 2 ringM / width) at the level's footprint (texelM 2^L); every row alike.
 */
export function ringPictures(dark, look = PATCH_LOOK, P = PATCH) {
  const out = [];
  for (let L = 0; ; L++) {
    const w = Math.max(1, look.size >> L), px = look.texelM * 2 ** L, grey = new Uint8Array(w * w);
    for (let k = 0; k < w; k++) {
      const e = -look.ringM + ((k + 0.5) * 2 * look.ringM) / w, v = Math.round(darkening(e, px, dark, P) * 255);
      for (let r = 0; r < w; r++) grey[r * w + k] = v;
    }
    out.push({ level: L, width: w, height: w, px, grey });
    if (w === 1) break;
  }
  return out;
}

// ---- cutting the patches from the road's triangles ----

/** A convex polygon of { x, z, u, v } cut to the side where f(vertex) >= 0 (f affine in x, z). */
function cut(poly, fn) {
  const out = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length], fa = fn(a), fb = fn(b);
    if (fa >= 0) out.push(a);
    if ((fa >= 0) !== (fb >= 0)) {
      const t = fa / (fa - fb);
      out.push({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, u: a.u + (b.u - a.u) * t, v: a.v + (b.v - a.v) * t });
    }
  }
  return out;
}
const area = (poly) => { let s = 0; for (let i = 0; i < poly.length; i++) { const a = poly[i], b = poly[(i + 1) % poly.length]; s += a.x * b.z - b.x * a.z; } return s / 2; };
/** The three half-planes of a triangle in x, z (inside >= 0), whichever way it winds. */
function halfPlanes(t) {
  const s = Math.sign((t[1][0] - t[0][0]) * (t[2][2] - t[0][2]) - (t[1][2] - t[0][2]) * (t[2][0] - t[0][0])) || 1;
  return [0, 1, 2].map((k) => {
    const a = t[k], b = t[(k + 1) % 3];
    return (p) => s * ((b[0] - a[0]) * (p.z - a[2]) - (b[2] - a[2]) * (p.x - a[0]));
  });
}
const clipTo = (poly, planes) => planes.reduce((p, h) => (p.length ? cut(p, h) : p), poly);
/** A convex polygon less a triangle: disjoint convex pieces. */
function subtract(poly, planes) {
  const out = [];
  let rest = poly;
  for (const h of planes) {
    const outside = cut(rest, (p) => -h(p));
    if (outside.length >= 3 && Math.abs(area(outside)) > 1e-7) out.push(outside);
    rest = cut(rest, h);
    if (rest.length < 3) break;
  }
  return out;
}
/** Barycentric weights of (x, z) in a triangle's x, z. */
function weights(t, x, z) {
  const [p, q, r] = t, d = (q[2] - r[2]) * (p[0] - r[0]) + (r[0] - q[0]) * (p[2] - r[2]);
  const l1 = ((q[2] - r[2]) * (x - r[0]) + (r[0] - q[0]) * (z - r[2])) / d, l2 = ((r[2] - p[2]) * (x - r[0]) + (p[0] - r[0]) * (z - r[2])) / d;
  return [l1, l2, 1 - l1 - l2];
}

/** Whether the shader wears a pixel of this linear colour (asphalt-wear.mjs `top < .08 && range < .015`). */
export function wearsColour(rgb, P = PATCH) {
  const top = Math.max(...rgb), range = top - Math.min(...rgb);
  return top < P.asphalt.top && range < P.asphalt.range;
}

/**
 * The road surfaces as the patches see them, by 10 m cell: `surfaces` [{ pos, nrm, indices, colour(v):
 * linear rgb of vertex v }] (the tile roads and freeways and the junction patches, as drawn). Each
 * triangle: its corners, normals, whether the shader wears it (every corner's colour worn and the face
 * flat), and which triangles lie over it (overlapping it in x, z and higher where they overlap, by less
 * than `overM`; level ones in the order given), worked out in the cells of `keys` (all where null).
 */
export function roadCells(surfaces, keys = null, look = PATCH_LOOK, P = PATCH) {
  const tris = [], cells = new Map();
  for (const s of surfaces) {
    for (let fi = 0; fi < s.indices.length; fi += 3) {
      const vs = [s.indices[fi], s.indices[fi + 1], s.indices[fi + 2]];
      const t = vs.map((v) => [s.pos[v * 3], s.pos[v * 3 + 1], s.pos[v * 3 + 2]]);
      const ux = t[1][0] - t[0][0], uy = t[1][1] - t[0][1], uz = t[1][2] - t[0][2], wx = t[2][0] - t[0][0], wy = t[2][1] - t[0][1], wz = t[2][2] - t[0][2];
      const face = [uy * wz - uz * wy, uz * wx - ux * wz, ux * wy - uy * wx], f2 = face[0] ** 2 + face[1] ** 2 + face[2] ** 2;
      if (f2 < 1e-12 || Math.abs(face[1]) < 1e-9) continue;
      const flat = face[1] * face[1] > P.asphalt.flat * f2;
      const worn = flat && vs.every((v) => wearsColour(s.colour(v), P));
      const id = tris.length;
      tris.push({ id, t, n: vs.map((v) => [s.nrm[v * 3], s.nrm[v * 3 + 1], s.nrm[v * 3 + 2]]), worn, planes: halfPlanes(t), over: [] });
      const xs = t.map((p) => p[0]), zs = t.map((p) => p[2]);
      for (let i = Math.floor(Math.min(...xs) / P.cellM); i <= Math.floor(Math.max(...xs) / P.cellM); i++)
        for (let j = Math.floor(Math.min(...zs) / P.cellM); j <= Math.floor(Math.max(...zs) / P.cellM); j++) {
          const k = `${i},${j}`; (cells.get(k) ?? cells.set(k, []).get(k)).push(id);
        }
    }
  }
  const heightAt = (tri, x, z) => { const w = weights(tri.t, x, z); return w[0] * tri.t[0][1] + w[1] * tri.t[1][1] + w[2] * tri.t[2][1]; };
  const asPoly = (t) => t.map((p) => ({ x: p[0], z: p[2], u: 0, v: 0 }));
  // (which triangles lie over a worn one: found within each cell it is in, of the cells asked for)
  for (const [key, ids] of cells) {
    if (keys && !keys.has(key)) continue;
    for (const a of ids) {
      const A = tris[a]; if (!A.worn) continue;
      A.seen ??= new Set();
      for (const b of ids) {
        if (a === b || A.seen.has(b)) continue;
        A.seen.add(b);
        const B = tris[b], both = clipTo(asPoly(A.t), B.planes);
        if (both.length < 3 || Math.abs(area(both)) <= 1e-6) continue;
        const cx = both.reduce((s, p) => s + p.x, 0) / both.length, cz = both.reduce((s, p) => s + p.z, 0) / both.length;
        const dh = heightAt(B, cx, cz) - heightAt(A, cx, cz);
        if (dh < look.overM && (dh > 1e-3 || (dh >= -1e-3 && b < a))) A.over.push(b);
      }
    }
  }
  for (const t of tris) delete t.seen;
  return { tris, cells, heightAt };
}

/**
 * The patches of the given cells (`keys`, 'i,j') cut from the road (`roadCells`): one part a darkening
 * step, { dark, positions, normals, uvs, indices }, and counts.
 */
export function cutPatches(road, keys, look = PATCH_LOOK, P = PATCH) {
  const steps = darkSteps(look, P), parts = steps.map((dark) => ({ dark, positions: [], normals: [], uvs: [], indices: [] }));
  const stats = { cells: 0, patches: 0, drawn: 0, outline: 0, triangles: 0, worn: 0, under: 0 };
  for (const key of [...keys].sort()) {
    const ids = road.cells.get(key); if (!ids) continue;
    const worn = ids.filter((id) => road.tris[id].worn); if (!worn.length) continue;
    stats.cells++;
    const [ci, cj] = key.split(',').map(Number), patch = patchOf(ci, cj, P);
    if (!patch) continue;
    stats.patches++;
    const shape = patchTriangles(patch, look, P), part = parts[darkStep(patch.dark, look, P)];
    let drawn = 0;
    for (const id of worn) {
      const T = road.tris[id];
      for (const tri of shape.tris) {
        const poly = clipTo(tri.xz.map(([x, z], k) => ({ x, z, u: tri.uv[k][0], v: tri.uv[k][1] })), T.planes);
        if (poly.length < 3 || Math.abs(area(poly)) < 1e-7) continue;
        let pieces = [poly];
        for (const o of T.over) { pieces = pieces.flatMap((p) => subtract(p, road.tris[o].planes)); if (!pieces.length) break; }
        if (T.over.length && pieces.length !== 1) stats.under++;
        for (const p of pieces) {
          const base = part.positions.length / 3;
          for (const q of p) {
            const w = weights(T.t, q.x, q.z), y = w[0] * T.t[0][1] + w[1] * T.t[1][1] + w[2] * T.t[2][1];
            const n = [0, 1, 2].map((c) => w[0] * T.n[0][c] + w[1] * T.n[1][c] + w[2] * T.n[2][c]), nl = Math.hypot(...n) || 1;
            part.positions.push(q.x, y + look.liftM, q.z);
            part.normals.push(n[0] / nl, n[1] / nl, n[2] / nl);
            part.uvs.push(q.u, q.v);
          }
          // (a fan, wound anticlockwise seen from above: the road's own face up)
          const up = area(p) < 0;
          for (let k = 1; k + 1 < p.length; k++) part.indices.push(base, base + (up ? k : k + 1), base + (up ? k + 1 : k));
          drawn += p.length - 2;
        }
      }
    }
    if (drawn) { stats.drawn++; stats.outline += shape.points; stats.triangles += drawn; }
    stats.worn += worn.length;
  }
  return { parts: parts.filter((p) => p.indices.length), stats };
}

/** The cells within `reachM` of the points of a line ([[x, z], ...] a few metres apart). */
export function cellsNear(points, look = PATCH_LOOK, P = PATCH) {
  const keys = new Set(), r = look.reachM, c = P.cellM;
  for (const [x, z] of points)
    for (let i = Math.floor((x - r) / c); i <= Math.floor((x + r) / c); i++)
      for (let j = Math.floor((z - r) / c); j <= Math.floor((z + r) / c); j++) {
        const dx = Math.max(i * c - x, 0, x - (i + 1) * c), dz = Math.max(j * c - z, 0, z - (j + 1) * c);
        if (dx * dx + dz * dz <= r * r) keys.add(`${i},${j}`);
      }
  return keys;
}

/** The patches' squares (the app makes and draws them by these, near the cab only: the shader shows them a few metres off). */
export const PATCH_CHUNK_M = 100;
/** A square is drawn while it is within this of the cab (FCMesh nodes `patches:<i>_<j>`, SceneryCulling). */
export const PATCH_DRAW_M = 60;
export const PATCH_FILE = 'road-patches.fcm';

/**
 * The patches as their own FCMesh file: `surfaces` (as roadCells takes them) and `line`, the points
 * of the course and the park ride ([[x, z], ...] a few metres apart). One material a darkening step
 * (black, see-through by its ring picture with its own levels, clamped), one node a square of the
 * world, its parts' vertices joined where pieces meet. Returns { bytes, view } (view for scene.json).
 */
export function roadPatchPack(surfaces, line, { look = PATCH_LOOK, P = PATCH, writeFCMesh, encodePNG, sha256 }) {
  const keys = cellsNear(line, look, P);
  const road = roadCells(surfaces, keys, look, P);
  const cut = cutPatches(road, keys, look, P);
  const steps = darkSteps(look, P), images = [], materials = [], pictures = {};
  for (const [k, dark] of steps.entries()) {
    const levels = ringPictures(dark, look, P);
    const ids = levels.map((l) => {
      const bytes = encodePNG(l.width, l.height, 1, l.grey);
      pictures[`road-patch-${k}-${l.level}`] = sha256(bytes);
      return images.push({ name: `road-patch-${k}-${l.level}`, bytes, mime: 'image/png' }) - 1;
    });
    materials.push({ name: `road-patch-${k}`, base: [0, 0, 0, 1], roughness: look.roughness, metallic: 0, opacityTex: ids[0], opacityMips: ids.slice(1), alpha: 'blend', wrap: 'clamp', dark: Math.round(dark * 1e4) / 1e4 });
  }
  const r = (v, d) => Math.round(v * 10 ** d) / 10 ** d;
  const squares = new Map();
  let triangles = 0, vertices = 0;
  for (const part of cut.parts) {
    const material = steps.indexOf(part.dark), Pp = part.positions, I = part.indices;
    for (let t = 0; t < I.length; t += 3) {
      const tri = [I[t], I[t + 1], I[t + 2]];
      const ax = Pp[tri[0] * 3], az = Pp[tri[0] * 3 + 2], bx = Pp[tri[1] * 3], bz = Pp[tri[1] * 3 + 2], cx = Pp[tri[2] * 3], cz = Pp[tri[2] * 3 + 2];
      if (Math.abs((bx - ax) * (cz - az) - (bz - az) * (cx - ax)) < 2e-8) continue;
      const name = `patches:${Math.floor((ax + bx + cx) / 3 / PATCH_CHUNK_M)}_${Math.floor((az + bz + cz) / 3 / PATCH_CHUNK_M)}`;
      const mats = squares.get(name) ?? squares.set(name, new Map()).get(name);
      const out = mats.get(material) ?? mats.set(material, { positions: [], normals: [], uvs: [], indices: [], seen: new Map() }).get(material);
      for (const v of tri) {
        const p = [r(Pp[v * 3], 4), r(Pp[v * 3 + 1], 4), r(Pp[v * 3 + 2], 4)], uv = [r(part.uvs[v * 2], 5), r(part.uvs[v * 2 + 1], 5)];
        const key = `${p.join(',')},${uv.join(',')}`;
        let j = out.seen.get(key);
        if (j === undefined) {
          j = out.positions.length / 3; out.seen.set(key, j);
          out.positions.push(...p);
          out.normals.push(...[0, 1, 2].map((c) => r(part.normals[v * 3 + c], 5)));
          out.uvs.push(...uv);
          vertices++;
        }
        out.indices.push(j);
      }
      triangles++;
    }
  }
  const nodes = [...squares.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([name, mats]) => ({
    name, parts: [...mats.entries()].sort(([a], [b]) => a - b).map(([material, { seen, ...p }]) => ({ material, ...p })),
  }));
  const bytes = writeFCMesh({ materials, images, nodes, meta: { kind: 'road-patches', chunkM: PATCH_CHUNK_M, drawM: PATCH_DRAW_M } });
  return {
    bytes,
    view: {
      source: ROAD_PATCH_SOURCE, file: PATCH_FILE, chunkM: PATCH_CHUNK_M, drawM: PATCH_DRAW_M, look,
      cells: cut.stats.cells, patches: cut.stats.patches, drawn: cut.stats.drawn, squares: nodes.length, triangles, vertices,
      darkSteps: steps.map((d) => r(d, 4)), pictures,
    },
  };
}
