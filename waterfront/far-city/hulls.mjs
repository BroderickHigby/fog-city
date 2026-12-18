// Far-cell hulls: what the far shader needs to know about each simplified building hull.
//
// A far cell (pipeline/lib/far.ts) is one mesh: the 100 m terrain lattice, then one convex hull
// for each tall building and for each cluster of low buildings (a row of houses or a block).
// A hull of n corners is written as n wall quads (4 vertices each: bottom a, bottom b, top b,
// top a) and then n roof vertices. Nothing says which vertex belongs to which hull, and the
// fragment shader cannot tell a wall's direction or a roof's edge from a flat colour.
//
// farHullAttributes() reads that vertex pattern once when a cell loads and returns three
// Int16 attributes (4 values each, decimetres) that a varying carries exactly:
//   fcFarA  a, b: the vertex in the hull's own frame (long axis a, short axis b, metres x 10)
//           walls: s (metres x 10 along the wall, 0 at its middle), t (depth below the roof line)
//           roofs: distance to hull edges 4 and 5
//   fcFarB  half length, half depth (of the hull's box; the depth is negative for a hull with a
//           corner over the water, a pier), height above its lowest ground,
//           kind * 4096 + seed   (kind 0 terrain or unknown, 1 wall, 2 roof; seed 0..4095)
//   fcFarC  walls: wall length, then the wall's outward normal (x, z) x 16384
//           roofs: distance to hull edges 0 to 3
// A convex roof's distance to its edge is the smallest of its edge-line distances, and each of
// those is linear, so the interpolated values are exact. Missing edges carry FAR_EDGE_NONE.
// Pure: no three.js. The caller wraps the arrays in buffer attributes.

/** Walls start this far below the lowest ground under a hull (FAR_DEFAULTS.skirtM in the pipeline). */
export const FAR_SKIRT_M = 3;
/** Edge slots a hull does not use. */
export const FAR_EDGE_NONE = 30000;
export const KIND_WALL = 1, KIND_ROOF = 2;
const DM = 10, MAX = 32767;
const q = (v) => Math.max(-MAX, Math.min(MAX, Math.round(v * DM)));

/** A stable 0..4095 seed from a hull's centre (metres). */
export function hullSeed(cx, cz) {
  let h = (Math.round(cx * 2) * 73856093) ^ (Math.round(cz * 2) * 19349663);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
  return ((h ^ (h >>> 15)) >>> 0) % 4096;
}

/**
 * The smallest box round a convex ring whose side lies along one of the ring's edges.
 * Returns the long axis (ux, uz), the centre and the half sizes (a along the long axis).
 */
export function hullBox(ring) {
  const n = ring.length;
  let best = null;
  for (let i = 0; i < n; i++) {
    const p = ring[i], r = ring[(i + 1) % n];
    const dx = r[0] - p[0], dz = r[1] - p[1], L = Math.hypot(dx, dz);
    if (!(L > 1e-6)) continue;
    const ux = dx / L, uz = dz / L;
    let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
    for (const [x, z] of ring) {
      const a = x * ux + z * uz, b = -x * uz + z * ux;
      if (a < a0) a0 = a; if (a > a1) a1 = a; if (b < b0) b0 = b; if (b > b1) b1 = b;
    }
    const area = (a1 - a0) * (b1 - b0);
    if (!best || area < best.area - 1e-9) best = { area, ux, uz, a0, a1, b0, b1 };
  }
  if (!best) return null;
  let { ux, uz, a0, a1, b0, b1 } = best;
  // The long side is the a axis.
  if (b1 - b0 > a1 - a0) { [ux, uz] = [-uz, ux]; [a0, a1, b0, b1] = [b0, b1, -a1, -a0]; }
  // One canonical direction, so a hull reads the same whichever edge was found first.
  if (ux < -1e-9 || (Math.abs(ux) <= 1e-9 && uz < 0)) { ux = -ux; uz = -uz; [a0, a1, b0, b1] = [-a1, -a0, -b1, -b0]; }
  const ca = (a0 + a1) / 2, cb = (b0 + b1) / 2;
  return { ux, uz, cx: ca * ux - cb * uz, cz: ca * uz + cb * ux, halfA: (a1 - a0) / 2, halfB: (b1 - b0) / 2 };
}

/**
 * @param {{ count: number, getX(i:number):number, getY(i:number):number, getZ(i:number):number }} position  local positions
 * @param {ArrayLike<number>} m  the mesh's world matrix (16 numbers, column major); only scale and translation are used
 * @returns {{ a: Int16Array, b: Int16Array, c: Int16Array, hulls: number, towers: number, walls: number, vertices: number, piers: number }}
 */
export function farHullAttributes(position, m) {
  const count = position.count;
  const A = new Int16Array(count * 4), B = new Int16Array(count * 4), C = new Int16Array(count * 4);
  const sx = m[0], sy = m[5], sz = m[10], tx = m[12], ty = m[13], tz = m[14];
  const X = (i) => position.getX(i), Y = (i) => position.getY(i), Z = (i) => position.getZ(i);
  const sameXZ = (i, j) => X(i) === X(j) && Z(i) === Z(j);
  // b0, b1, t1, t0: two bottom corners at one height, each top corner above its bottom corner.
  const isWall = (i) => i + 3 < count && sameXZ(i, i + 3) && sameXZ(i + 1, i + 2) && Y(i) === Y(i + 1)
    && Y(i + 3) > Y(i) && Y(i + 2) > Y(i + 1) && !sameXZ(i, i + 1);
  let hulls = 0, towers = 0, walls = 0, vertices = 0, piers = 0;
  let i = 0;
  while (i + 3 < count) {
    if (!isWall(i)) { i++; continue; }
    // Walls follow each other round the ring until it closes on the first corner.
    let n = 1;
    while (n < 12 && !sameXZ(i + 4 * (n - 1) + 1, i) && isWall(i + 4 * n) && sameXZ(i + 4 * n, i + 4 * (n - 1) + 1) && Y(i + 4 * n) === Y(i)) n++;
    const roof = i + 4 * n;
    let ok = n >= 3 && roof + n <= count && sameXZ(i + 4 * (n - 1) + 1, i);
    for (let k = 0; ok && k < n; k++) ok = sameXZ(roof + k, i + 4 * k) && Y(roof + k) === Y(i + 4 * k + 3);
    if (!ok) { i += 4; continue; }
    const ring = [], tops = [];
    for (let k = 0; k < n; k++) { ring.push([X(i + 4 * k) * sx + tx, Z(i + 4 * k) * sz + tz]); tops.push(Y(i + 4 * k + 3) * sy + ty); }
    const bottom = Y(i) * sy + ty;
    const box = hullBox(ring);
    if (!box) { i = roof + n; continue; }
    const height = Math.max(2, Math.min(...tops) - (bottom + FAR_SKIRT_M));
    let mx = 0, mz = 0;
    for (const [x, z] of ring) { mx += x / n; mz += z / n; }
    const seed = hullSeed(mx, mz);
    // Inward edge normals: the ring's turning direction decides which side is inside.
    let area2 = 0;
    for (let k = 0; k < n; k++) { const p = ring[k], r = ring[(k + 1) % n]; area2 += p[0] * r[1] - r[0] * p[1]; }
    const turn = area2 >= 0 ? 1 : -1;
    const edges = ring.map((p, k) => {
      const r = ring[(k + 1) % n], dx = r[0] - p[0], dz = r[1] - p[1], L = Math.hypot(dx, dz) || 1;
      return { px: p[0], pz: p[1], nx: (-dz / L) * turn, nz: (dx / L) * turn, L };
    });
    const frame = (x, z) => { const rx = x - box.cx, rz = z - box.cz; return [rx * box.ux + rz * box.uz, -rx * box.uz + rz * box.ux]; };
    // The pipeline stands a hull on ground 0 where a corner is over water: its walls then start at exactly -3 m.
    const afloat = bottom <= -FAR_SKIRT_M + 0.12;
    if (afloat) piers++;
    const common = (v, kind) => {
      B[v * 4] = q(box.halfA); B[v * 4 + 1] = afloat ? -Math.max(1, q(box.halfB)) : q(box.halfB); B[v * 4 + 2] = q(height); B[v * 4 + 3] = kind * 4096 + seed;
    };
    for (let k = 0; k < n; k++) {
      const L = edges[k].L, k1 = (k + 1) % n;
      // b0, b1, t1, t0
      const corner = [k, k1, k1, k], top = [false, false, true, true];
      for (let j = 0; j < 4; j++) {
        const v = i + 4 * k + j, c = corner[j], [a, b] = frame(ring[c][0], ring[c][1]);
        A[v * 4] = q(a); A[v * 4 + 1] = q(b);
        A[v * 4 + 2] = q(c === k ? -L / 2 : L / 2);
        A[v * 4 + 3] = top[j] ? 0 : q(tops[c] - bottom);
        C[v * 4] = q(L); C[v * 4 + 1] = Math.round(-edges[k].nx * 16384); C[v * 4 + 2] = Math.round(-edges[k].nz * 16384);
        common(v, KIND_WALL);
      }
    }
    for (let k = 0; k < n; k++) {
      const v = roof + k, [x, z] = ring[k], [a, b] = frame(x, z);
      A[v * 4] = q(a); A[v * 4 + 1] = q(b);
      for (let e = 0; e < 6; e++) {
        const d = e < n ? Math.max(0, (x - edges[e].px) * edges[e].nx + (z - edges[e].pz) * edges[e].nz) : FAR_EDGE_NONE / DM;
        const value = e < n ? q(d) : FAR_EDGE_NONE;
        if (e < 4) C[v * 4 + e] = value; else A[v * 4 + e - 2] = value;
      }
      common(v, KIND_ROOF);
    }
    hulls++; walls += n; vertices += 5 * n;
    if (height >= 60) towers++;
    i = roof + n;
  }
  return { a: A, b: B, c: C, hulls, towers, walls, vertices, piers };
}
