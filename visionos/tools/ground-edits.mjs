// The game's edits to its ground (capture-ground-edits.mjs's pictures of its own ground material) on
// the app's ground: where the game cuts its ground away the app's lattice is cut too, and where the game
// paints over it the app lays the paint a little above it, cut out by how much the game paints.
//
// The app's ground is the tiles' 10 m lattice (export-scene.mjs), a colour per triangle. A triangle a
// cut crosses is quartered, and its quarters again, down to CUT_SPLITS times, each kept whole where the
// game draws all of it and dropped where it draws none; at the last split a piece is kept by its middle.
// A piece's corners are its own (its parent's colour, as the first corner's colour names a triangle's,
// and the parent's cover where a corner of the parent is cover green; its height and normal the
// parent's, blended): so the drawn ground keeps its colours, and the grass over it its places.
import { readPNG } from './road-air.mjs';

/** Times a 10 m lattice triangle is quartered where a cut crosses it (its legs 10 m down to 0.31 m). */
export const CUT_SPLITS = 5;
/** How far over the ground the paint lies: over the grass (ground-cover.mjs COVER.liftM 1 cm), under the game's lawn beds (2 cm). */
export const PAINT_LIFT_M = 0.015;
/** The paint's cut-out: the app draws a texel where the game paints at least this much of it. */
export const PAINT_CUTOFF = 0.5;
/** A ground triangle carries the paint where any texel in it is painted at least this much (the cut-out takes the rest). */
const PAINT_KEEP = 0.2;

/** Bilinear over a grey picture's texel centres (clamped at its edge), 0 to 1, at texel coordinates (u, v). */
function bilinear(img, u, v) {
  const { width: w, height: h, px, channels } = img;
  const fx = Math.min(Math.max(u - 0.5, 0), w - 1), fy = Math.min(Math.max(v - 0.5, 0), h - 1);
  const x0 = Math.floor(fx), y0 = Math.floor(fy), x1 = Math.min(x0 + 1, w - 1), y1 = Math.min(y0 + 1, h - 1), tx = fx - x0, ty = fy - y0;
  const at = (x, y) => px[(y * w + x) * channels];
  return ((at(x0, y0) * (1 - tx) + at(x1, y0) * tx) * (1 - ty) + (at(x0, y1) * (1 - tx) + at(x1, y1) * tx) * ty) / 255;
}

/** An area's picture read at world (x, z): its window's texels, row 0 at the window's north edge. */
function areaSampler(area, img) {
  const [x0, z0, x1, z1] = area.window;
  if (img.width !== (x1 - x0) * area.pxPerM || img.height !== (z1 - z0) * area.pxPerM) throw new Error(`ground edits: ${area.id}'s picture is not its window`);
  return {
    area, inside: (x, z) => x >= x0 && x <= x1 && z >= z0 && z <= z1,
    overlaps: (lo, hi) => !(hi[0] < x0 || lo[0] > x1 || hi[1] < z0 || lo[1] > z1),
    at: (x, z) => bilinear(img, (x - x0) * area.pxPerM, (z - z0) * area.pxPerM),
  };
}

/** Points over a triangle (its corners' x, z) no further apart than `step`: its corners, edges and inside. */
function* over(tri, step) {
  const [a, b, c] = tri;
  const edge = Math.max(Math.hypot(b[0] - a[0], b[2] - a[2]), Math.hypot(c[0] - b[0], c[2] - b[2]), Math.hypot(a[0] - c[0], a[2] - c[2]));
  const n = Math.max(1, Math.ceil(edge / step));
  for (let i = 0; i <= n; i++) for (let j = 0; j <= n - i; j++) {
    const s = i / n, t = j / n;
    yield [a[0] + (b[0] - a[0]) * s + (c[0] - a[0]) * t, a[2] + (b[2] - a[2]) * s + (c[2] - a[2]) * t];
  }
}

const round = (v, d) => { const k = 10 ** d; return Math.round(v * k) / k; };
const bounds = (tri) => [[Math.min(tri[0][0], tri[1][0], tri[2][0]), Math.min(tri[0][2], tri[1][2], tri[2][2])], [Math.max(tri[0][0], tri[1][0], tri[2][0]), Math.max(tri[0][2], tri[1][2], tri[2][2])]];

/** The cuts in a record (capture-ground-edits.mjs): `drawn(x, z)` the share of the ground the game draws there (1 outside every cut). */
export function groundCuts(record, files) {
  const masks = record.areas.filter((a) => a.carry.includes('cut')).map((a) => areaSampler(a, readPNG(files.get(a.pictures.drawn.file))));
  const drawn = (x, z) => {
    let share = 1;
    for (const m of masks) if (m.inside(x, z)) share = Math.min(share, m.at(x, z));
    return share;
  };
  return { masks, drawn };
}

/**
 * A tile's ground (pos, nrm, col with 4 a vertex, indices) cut where the game's ground is not drawn,
 * and the cover's green flags (one a vertex, or null) for it. Returns the new ground and flags (null
 * when no cut reaches the tile) and counts.
 */
export function cutGround(ground, green, cuts) {
  const { pos, nrm, col, indices } = ground;
  const n0 = pos.length / 3;
  const touching = (tri) => { const [lo, hi] = bounds(tri); return cuts.masks.filter((m) => m.overlaps(lo, hi)); };
  const corner = (v) => [pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2], nrm[v * 3], nrm[v * 3 + 1], nrm[v * 3 + 2]];
  const P = [], N = [], C = [], G = [], I = [];
  const stats = { dropped: 0, split: 0, pieces: 0 };
  let reached = false;
  for (let f = 0; f < indices.length; f += 3) {
    const ids = [indices[f], indices[f + 1], indices[f + 2]], tri = ids.map(corner), masks = touching(tri);
    if (!masks.length) { I.push(...ids); continue; }
    reached = true;
    // (half a texel of the finest picture over it)
    const step = 0.5 / Math.max(...masks.map((m) => m.area.pxPerM));
    const drawnAt = (x, z) => { let s = 1; for (const m of masks) if (m.inside(x, z)) s = Math.min(s, m.at(x, z)); return s; };
    // 2: drawn all over, 0: nowhere, 1: some
    const seen = (t) => {
      let yes = false, no = false;
      for (const [x, z] of over(t, step)) { if (drawnAt(x, z) >= 0.5) yes = true; else no = true; if (yes && no) return 1; }
      return yes ? 2 : 0;
    };
    const whole = seen(tri);
    if (whole === 2) { I.push(...ids); continue; }
    if (whole === 0) { stats.dropped++; continue; }
    stats.split++;
    const colour = [col[ids[0] * 4], col[ids[0] * 4 + 1], col[ids[0] * 4 + 2], col[ids[0] * 4 + 3]];
    const covered = green ? (green[ids[0]] || green[ids[1]] || green[ids[2]] ? 1 : 0) : 0;
    const at = new Map();
    const vertex = (q) => {
      const key = `${q[0]},${q[2]}`;
      let j = at.get(key);
      if (j === undefined) {
        j = n0 + P.length / 3; at.set(key, j);
        const len = Math.hypot(q[3], q[4], q[5]) || 1;
        P.push(q[0], q[1], q[2]); N.push(q[3] / len, q[4] / len, q[5] / len); C.push(...colour); G.push(covered);
      }
      return j;
    };
    const half = (a, b) => a.map((e, k) => (e + b[k]) / 2);
    const emit = (t, depth) => {
      const s = seen(t);
      if (!s) return;
      if (s === 1 && depth < CUT_SPLITS) {
        const [a, b, c] = t, ab = half(a, b), bc = half(b, c), ca = half(c, a);
        for (const q of [[a, ab, ca], [ab, b, bc], [ca, bc, c], [ab, bc, ca]]) emit(q, depth + 1);
        return;
      }
      if (s === 1 && drawnAt((t[0][0] + t[1][0] + t[2][0]) / 3, (t[0][2] + t[1][2] + t[2][2]) / 3) < 0.5) return;
      for (const q of t) I.push(vertex(q));
      stats.pieces++;
    };
    const [a, b, c] = tri, ab = half(a, b), bc = half(b, c), ca = half(c, a);
    for (const q of [[a, ab, ca], [ab, b, bc], [ca, bc, c], [ab, bc, ca]]) emit(q, 1);
  }
  if (!reached) return { ground: null, green: null, stats };
  const grow = (A, more) => { const out = new A.constructor(A.length + more.length); out.set(A); out.set(more, A.length); return out; };
  return {
    ground: { ...ground, pos: grow(pos, P), nrm: grow(nrm, N), col: grow(col, C), indices: I },
    green: green ? [...green, ...G] : null,
    stats,
  };
}

/** The paints in a record (capture-ground-edits.mjs): each area's picture of how much it paints. */
export function groundPaints(record, files) {
  return record.areas.filter((a) => a.carry.includes('paint')).map((a) => areaSampler(a, readPNG(files.get(a.pictures.alpha.file))));
}

/**
 * The part of a tile's ground (after its conform) a paint lies on: every triangle with a texel painted
 * at least PAINT_KEEP, its corners PAINT_LIFT_M up, with the ground's normals and uvs in the paint's
 * picture (u east, v north up: row 0 at the window's north edge, as the app reads a picture's rows).
 */
export function paintPart(ground, paint) {
  const { pos, nrm, indices } = ground, [x0, z0, x1, z1] = paint.area.window, step = 1 / paint.area.pxPerM;
  const P = [], N = [], U = [], I = [], at = new Map();
  const corner = (v) => [pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2]];
  for (let f = 0; f < indices.length; f += 3) {
    const ids = [indices[f], indices[f + 1], indices[f + 2]], tri = ids.map(corner), [lo, hi] = bounds(tri);
    if (!paint.overlaps(lo, hi)) continue;
    let painted = false;
    for (const [x, z] of over(tri, step)) if (paint.inside(x, z) && paint.at(x, z) >= PAINT_KEEP) { painted = true; break; }
    if (!painted) continue;
    for (const v of ids) {
      let j = at.get(v);
      if (j === undefined) {
        j = P.length / 3; at.set(v, j);
        const x = pos[v * 3], z = pos[v * 3 + 2];
        P.push(round(x, 4), round(pos[v * 3 + 1] + PAINT_LIFT_M, 4), round(z, 4)); N.push(round(nrm[v * 3], 5), round(nrm[v * 3 + 1], 5), round(nrm[v * 3 + 2], 5));
        U.push(round((x - x0) / (x1 - x0), 7), round(1 - (z - z0) / (z1 - z0), 7));
      }
      I.push(j);
    }
  }
  return { positions: P, normals: N, uvs: U, indices: I };
}

/**
 * A part (positions, normals, uvs, indices: the grass's, under a paint) without what the paints hide:
 * a triangle wholly painted (at least PAINT_CUTOFF all over) is dropped, one the paint's edge crosses is
 * quartered as a cut's are (its uvs blended: they are planar in its corners' x, z) and each piece kept
 * by whether it is painted, the last by its middle. `paints` as groundPaints gives them.
 */
export function clipUnderPaint(part, paints) {
  const { positions: P0, normals: N0, uvs: U0, indices: I0 } = part;
  let dropped = 0, split = 0;
  // (a part no paint reaches is kept as it is)
  const lo = [Infinity, Infinity], hi = [-Infinity, -Infinity];
  for (let v = 0; v < P0.length / 3; v++) { lo[0] = Math.min(lo[0], P0[v * 3]); lo[1] = Math.min(lo[1], P0[v * 3 + 2]); hi[0] = Math.max(hi[0], P0[v * 3]); hi[1] = Math.max(hi[1], P0[v * 3 + 2]); }
  if (!paints.some((p) => p.overlaps(lo, hi))) return { part, dropped, split };
  const P = [], N = [], U = [], I = [], at = new Map();
  const corner = (v) => [P0[v * 3], P0[v * 3 + 1], P0[v * 3 + 2], N0[v * 3], N0[v * 3 + 1], N0[v * 3 + 2], U0[v * 2], U0[v * 2 + 1]];
  const vertex = (q) => {
    const key = q.join(',');
    let j = at.get(key);
    if (j === undefined) {
      j = P.length / 3; at.set(key, j);
      const len = Math.hypot(q[3], q[4], q[5]) || 1;
      P.push(round(q[0], 4), round(q[1], 4), round(q[2], 4)); N.push(round(q[3] / len, 5), round(q[4] / len, 5), round(q[5] / len, 5)); U.push(round(q[6], 7), round(q[7], 7));
    }
    return j;
  };
  const half = (a, b) => a.map((e, k) => (e + b[k]) / 2);
  for (let f = 0; f < I0.length; f += 3) {
    const tri = [I0[f], I0[f + 1], I0[f + 2]].map(corner), [lo, hi] = bounds(tri);
    const over_ = paints.filter((p) => p.overlaps(lo, hi));
    if (!over_.length) { for (const q of tri) I.push(vertex(q)); continue; }
    const step = 0.5 / Math.max(...over_.map((p) => p.area.pxPerM));
    const paintedAt = (x, z) => over_.some((p) => p.inside(x, z) && p.at(x, z) >= PAINT_CUTOFF);
    // 2: painted all over, 0: nowhere, 1: some
    const seen = (t) => {
      let yes = false, no = false;
      for (const [x, z] of over(t, step)) { if (paintedAt(x, z)) yes = true; else no = true; if (yes && no) return 1; }
      return yes ? 2 : 0;
    };
    const emit = (t, depth) => {
      const s = seen(t);
      if (s === 2) return;
      if (s === 1 && depth < CUT_SPLITS) {
        const [a, b, c] = t, ab = half(a, b), bc = half(b, c), ca = half(c, a);
        for (const q of [[a, ab, ca], [ab, b, bc], [ca, bc, c], [ab, bc, ca]]) emit(q, depth + 1);
        return;
      }
      if (s === 1 && paintedAt((t[0][0] + t[1][0] + t[2][0]) / 3, (t[0][2] + t[1][2] + t[2][2]) / 3)) return;
      for (const q of t) I.push(vertex(q));
    };
    const s = seen(tri);
    if (s === 2) { dropped++; continue; }
    if (s === 0) { for (const q of tri) I.push(vertex(q)); continue; }
    split++;
    emit(tri, 0);
  }
  return { part: { positions: P, normals: N, uvs: U, indices: I }, dropped, split };
}

/** A ground colour (linear) in the water's blues: the seabed and wet edges the tiles carry. */
export const isWaterColour = (c) => c[2] > c[0] * 1.6 && c[2] > c[1] * 1.08;
/**
 * A tile's ground with its shore blended as the game blends it. The game draws the lattice with its
 * vertices' colours blended across each triangle, so a triangle from the sand of a seawall to a corner
 * in the water's colour fades from one to the other; the app gives a triangle one colour (its first
 * corner's: RealityKit's materials have no vertex colours), so the shore stood out in pale teeth. Each
 * triangle with corners both in and out of the water's colours (`isWater`, on a linear colour) is cut
 * where the colour of its corners nearest the game's blend changes, and each piece takes that corner's
 * colour, on corners of its own (its grass flag the parent's, where any corner of the parent is cover
 * green). The blend is linear across the triangle, so which corner colour is nearest changes along
 * straight lines (between two colours, the blend's half-way line) and a piece is the triangle clipped
 * by them. So the sand meets the water where the game's fade is half-way, and the ground keeps the
 * game's own colours: the export draws a triangle in the nearest of a few colours (export-scene.mjs
 * groundK), and the blend's in-between greys would move those or land on one of the grass's. Returns
 * the new ground and flags (null when the tile has no such triangle), how many triangles were blended
 * and how many pieces they make.
 */
export function blendShore(ground, green, isWater) {
  const { pos, nrm, col, indices } = ground;
  const n0 = pos.length / 3, P = [], N = [], C = [], G = [], I = [];
  let blended = 0, pieces = 0;
  const rgb = (v) => [col[v * 4], col[v * 4 + 1], col[v * 4 + 2]];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  for (let f = 0; f < indices.length; f += 3) {
    const ids = [indices[f], indices[f + 1], indices[f + 2]], wet = ids.map((v) => isWater(rgb(v)));
    if (wet.every(Boolean) || !wet.some(Boolean)) { I.push(...ids); continue; }
    blended++;
    const covered = green ? (green[ids[0]] || green[ids[1]] || green[ids[2]] ? 1 : 0) : 0;
    const cs = ids.map(rgb);
    // the distinct corner colours, each with the corner it came from
    const own = [];
    for (let k = 0; k < 3; k++) if (!own.some((o) => o.c.every((e, q) => e === cs[k][q]))) own.push({ c: cs[k], v: ids[k] });
    for (const o of own) {
      // (nearer o than q: |b - o|^2 - |b - q|^2 <= 0, affine in the blend b, so in the barycentric
      // weights: the corners' own values, weighed)
      let poly = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
      for (const q of own) {
        if (q === o || !poly.length) continue;
        const at = cs.map((c) => -2 * dot(c, [o.c[0] - q.c[0], o.c[1] - q.c[1], o.c[2] - q.c[2]]) + dot(o.c, o.c) - dot(q.c, q.c));
        const value = (w) => w[0] * at[0] + w[1] * at[1] + w[2] * at[2];
        const out = [];
        for (let i = 0; i < poly.length; i++) {
          const a = poly[i], b = poly[(i + 1) % poly.length], fa = value(a), fb = value(b);
          if (fa <= 0) out.push(a);
          if ((fa <= 0) !== (fb <= 0)) { const t = fa / (fa - fb); out.push(a.map((e, k) => e + (b[k] - e) * t)); }
        }
        poly = out;
      }
      if (poly.length < 3) continue;
      const at = (w) => {
        const p = [0, 0, 0], n = [0, 0, 0];
        for (let k = 0; k < 3; k++) for (let q = 0; q < 3; q++) { p[q] += w[k] * pos[ids[k] * 3 + q]; n[q] += w[k] * nrm[ids[k] * 3 + q]; }
        const len = Math.hypot(n[0], n[1], n[2]) || 1;
        return { p, n: n.map((e) => e / len) };
      };
      const colour = [col[o.v * 4], col[o.v * 4 + 1], col[o.v * 4 + 2], col[o.v * 4 + 3]];
      const corners = poly.map(at);
      for (let i = 1; i + 1 < corners.length; i++) {
        const tri = [corners[0], corners[i], corners[i + 1]];
        // (a sliver where the clip line runs through a corner: none; judged on the weights, which the
        // colours alone give, so the same however precisely the positions are read)
        const [a, b, c] = [poly[0], poly[i], poly[i + 1]];
        if (Math.abs((b[1] - a[1]) * (c[2] - a[2]) - (c[1] - a[1]) * (b[2] - a[2])) < 1e-9) continue;
        for (const q of tri) {
          I.push(n0 + P.length / 3);
          P.push(...q.p); N.push(...q.n); C.push(...colour); G.push(covered);
        }
        pieces++;
      }
    }
  }
  if (!blended) return { ground: null, green: null, blended, pieces };
  const grow = (A, more) => { const out = new A.constructor(A.length + more.length); out.set(A); out.set(more, A.length); return out; };
  return {
    ground: { ...ground, pos: grow(pos, P), nrm: grow(nrm, N), col: grow(col, C), indices: I },
    green: green ? [...green, ...G] : null,
    blended,
    pieces,
  };
}
