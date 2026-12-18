// Pure geometry and decisions for the waterfront public art: the ribbon strip draped on the drawn
// ground, polyline helpers, level-of-detail choice and the solid circles the cab meets. No three.js,
// DOM, clock or Math.random; models.js turns these arrays into meshes.

/** Strip and glass heights above the drawn ground (metres). The strip is flush paving. */
export const STRIP_LIFT = 0.02, GLASS_LIFT = 0.024;
/** Skirt depth below the drawn ground at the strip's outer edges (hides gaps at grazing angles). */
export const SKIRT_DEPTH = 0.05;
/** Station spacing along the ribbon (metres). */
export const RIBBON_STEP = 1.5;

/** Total length of a polyline [[x, z], ...]. */
export function lineLength(line) {
  let L = 0;
  for (let i = 1; i < line.length; i++) L += Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]);
  return L;
}

/** Shortest distance from (x, z) to a polyline. */
export function lineDistance(line, x, z) {
  let best = Infinity;
  for (let i = 1; i < line.length; i++) {
    const [ax, az] = line[i - 1], [bx, bz] = line[i], dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz;
    const t = L2 > 0 ? Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / L2)) : 0;
    best = Math.min(best, Math.hypot(x - ax - dx * t, z - az - dz * t));
  }
  return best;
}

/**
 * Stations along a polyline every `step` metres (plus both ends): { x, z, d, tx, tz, nx, nz }.
 * The tangent is the chord over ±2 m so the strip mitres smoothly at a vertex; n is its right
 * normal (+x when heading north), matching the route's offset convention.
 */
export function stations(line, step = RIBBON_STEP) {
  const cum = [0];
  for (let i = 1; i < line.length; i++) cum.push(cum[i - 1] + Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]));
  const total = cum.at(-1);
  const pointAt = (d) => {
    d = Math.max(0, Math.min(total, d));
    let i = 1;
    while (i < cum.length - 1 && cum[i] < d) i++;
    const t = cum[i] > cum[i - 1] ? (d - cum[i - 1]) / (cum[i] - cum[i - 1]) : 0;
    return [line[i - 1][0] + (line[i][0] - line[i - 1][0]) * t, line[i - 1][1] + (line[i][1] - line[i - 1][1]) * t];
  };
  const out = [], n = Math.max(1, Math.ceil(total / step));
  for (let k = 0; k <= n; k++) {
    const d = (total * k) / n, [x, z] = pointAt(d), a = pointAt(d - 2), b = pointAt(d + 2);
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, tx = (b[0] - a[0]) / L, tz = (b[1] - a[1]) / L;
    out.push({ x, z, d, tx, tz, nx: -tz, nz: tx });
  }
  return out;
}

/**
 * The ribbon as two draped meshes. `strip`: the white paving band in two halves either side of the
 * glass, with skirts at both outer edges. `glass`: the centre inlay. Each is
 * { positions: Float32Array, normals: Float32Array, indices: Uint32Array }.
 */
export function ribbonArrays(line, ground, { width = 1.524, glass = 0.2032, step = RIBBON_STEP } = {}) {
  const st = stations(line, step), hw = width / 2, hg = glass / 2;
  const strip = { p: [], n: [], i: [] }, inlay = { p: [], n: [], i: [] };
  const top = (s, u, lift) => { const x = s.x + s.nx * u, z = s.z + s.nz * u; return [x, ground(x, z) + lift, z]; };
  // Strip: per station 6 vertices: outer-left skirt foot, outer-left, glass-left, glass-right, outer-right, outer-right foot.
  for (const s of st) {
    const L = top(s, -hw, STRIP_LIFT), R = top(s, hw, STRIP_LIFT);
    strip.p.push(L[0], L[1] - STRIP_LIFT - SKIRT_DEPTH, L[2], ...L, ...top(s, -hg, STRIP_LIFT), ...top(s, hg, STRIP_LIFT), ...R, R[0], R[1] - STRIP_LIFT - SKIRT_DEPTH, R[2]);
    strip.n.push(-s.nx, 0, -s.nz, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, s.nx, 0, s.nz);
    inlay.p.push(...top(s, -hg, GLASS_LIFT), ...top(s, hg, GLASS_LIFT));
    inlay.n.push(0, 1, 0, 0, 1, 0);
  }
  // Winding: counter-clockwise seen from above (+y) and from outside for the skirts.
  for (let k = 1; k < st.length; k++) {
    const a = (k - 1) * 6, b = k * 6;
    for (const [u, v] of [[0, 1], [1, 2], [3, 4], [4, 5]]) strip.i.push(a + u, a + v, b + u, a + v, b + v, b + u);
    const c = (k - 1) * 2, d = k * 2;
    inlay.i.push(c, c + 1, d, c + 1, d + 1, d);
  }
  const pack = (g) => ({ positions: new Float32Array(g.p), normals: new Float32Array(g.n), indices: new Uint32Array(g.i) });
  return { strip: pack(strip), glass: pack(inlay), stations: st.length, length: st.at(-1).d };
}

/**
 * Level of detail with hysteresis. Levels: 'near', 'far', 'off'. `r` holds the enter distances
 * (near, far) and the leave distances (nearLeave, farLeave).
 */
export function lodLevel(distance, current, r) {
  if (current === 'near') {
    if (distance <= r.nearLeave) return 'near';
    return distance <= r.far ? 'far' : 'off';
  }
  if (distance <= r.near) return 'near';
  if (current === 'far' ? distance <= r.farLeave : distance <= r.far) return 'far';
  return 'off';
}

/** Model-frame solid circles [x, z, r] (model faces -z, x to its right). */
export const SOLIDS = Object.freeze({
  // Torso and coiled tail; the steel plate and the root fingers are flat and can be driven over.
  coralee: Object.freeze([[-0.85, 0.0, 0.6], [-0.2, -0.42, 0.42], [0.55, -0.44, 0.36], [1.3, -0.3, 0.3], [1.9, 0.0, 0.3]]),
  // The two side posts of the frame. The opening between them is open (see README.md).
  frame: Object.freeze([[-1.8, 0, 0.5], [1.8, 0, 0.5]]),
});

/** Model-frame point to world, for an anchor { x, z, heading } (rotation.y = -heading). */
export function toWorld(anchor, mx, mz) {
  const c = Math.cos(anchor.heading), s = Math.sin(anchor.heading);
  // rotation.y = -h maps model (x, z) to (x cos h - z sin h, x sin h + z cos h).
  return { x: anchor.x + mx * c - mz * s, z: anchor.z + mx * s + mz * c };
}

/** World solid circles for a placed installation: [{ x, z, r }]. */
export function solidCircles(kind, anchor) {
  return (SOLIDS[kind] ?? []).map(([mx, mz, r]) => ({ ...toWorld(anchor, mx, mz), r }));
}

/** A small deterministic hash in [0, 1) for two integers and a salt (mosaic colours). */
export function hash01(i, j, salt = 0) {
  let h = (Math.imul(i | 0, 374761393) + Math.imul(j | 0, 668265263) + Math.imul(salt | 0, 2147483647)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
