// Marine Drive, Torpedo Wharf to Fort Point: the street lines this correction grades, and the
// plane geometry it needs (arc length, signed offset, the smoother). No three.js and no DOM.
//
// Lines. DataSF "Streets - Active and Retired" (3psu-pn9h), as roads.json has them:
//  - c15184000 Marine Dr, n54193000 (Mason St, east of Torpedo Wharf) to n51484000 (Long Ave).
//  - c19507000 Marine Dr, n51484000 to n51483000 (the Fort Point lot under the bridge).
//  - c19490000 Long Ave, n51328000 (Lincoln Blvd) down the bluff to n51484000.
// The lines are kept: no street moves. Only the ground under and beside them is graded.

/** The DataSF records the correction was checked against, exactly as roads.json has them. */
export const DATASF_LINES = Object.freeze({
  c15184000: Object.freeze({ a: 'n51484000', b: 'n54193000', widthM: 11, points: [[-6850.36, -1444.21], [-6826.17, -1438.62], [-6805.31, -1423.83], [-6796.8, -1397.52], [-6790.96, -1371.82], [-6775.74, -1341.68], [-6762.03, -1320.11], [-6738.99, -1296.09], [-6709.99, -1272.2], [-6686.33, -1250.19], [-6669.02, -1211.93]] }),
  c19507000: Object.freeze({ a: 'n51484000', b: 'n51483000', widthM: 11, points: [[-6850.36, -1444.21], [-6870.68, -1459.23], [-6912.73, -1478.13], [-6969.48, -1489.97], [-6989.54, -1493.66], [-7020.64, -1495.49], [-7077.61, -1495.05], [-7147.79, -1505.07], [-7201.59, -1519.43], [-7244.16, -1536.53], [-7259.17, -1550.75], [-7278.44, -1599.06], [-7288.96, -1632.1], [-7301.69, -1684.99]] }),
  c19490000: Object.freeze({ a: 'n51328000', b: 'n51484000', widthM: 11, points: [[-6714.59, -1143.49], [-6712.6, -1169.37], [-6715.67, -1193.8], [-6727.2, -1216.17], [-6737.35, -1229.84], [-6768.89, -1256.75], [-6785.44, -1275.25], [-6798.08, -1294.65], [-6806.13, -1316.04], [-6818.54, -1392.33], [-6824.9, -1410.34], [-6833.73, -1426.87], [-6850.36, -1444.21]] }),
});

/** Marine Dr as one line, east (Mason St) to west (Fort Point): c15184000 reversed, then c19507000. */
export const MARINE_LINE = Object.freeze([...DATASF_LINES.c15184000.points.slice().reverse(), ...DATASF_LINES.c19507000.points.slice(1)]);
/** Long Ave from the Marine Dr junction up the bluff: c19490000 reversed. */
export const LONG_LINE = Object.freeze(DATASF_LINES.c19490000.points.slice().reverse());

/** Cumulative arc length of a polyline. */
export function arcLengths(points) {
  const cum = [0];
  for (let i = 1; i < points.length; i++) cum.push(cum[i - 1] + Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]));
  return cum;
}

/** The point and unit direction at arc length s (clamped to the line). */
export function pointAt(points, cum, s) {
  const t = Math.max(0, Math.min(cum.at(-1), s));
  let i = 1;
  while (i < points.length - 1 && cum[i] < t) i++;
  const [ax, az] = points[i - 1], [bx, bz] = points[i], l = cum[i] - cum[i - 1] || 1, f = (t - cum[i - 1]) / l;
  return { x: ax + (bx - ax) * f, z: az + (bz - az) * f, dx: (bx - ax) / l, dz: (bz - az) / l };
}

/**
 * Where (x, z) lies against a polyline: arc length s of the nearest point, the signed offset d
 * (positive on the left of travel), the distance, and how far past either end the point lies
 * along the end segment (0 between the ends). For a direction (dx, dz) in this frame (+x east,
 * +z south) the left side is (dz, -dx): travelling west (-1, 0), left is (0, 1), south.
 */
export function project(points, cum, x, z) {
  // (some 100,000 questions before the first picture: no object per segment, and Math.hypot only for a
  // segment whose squared distance is not clearly past the nearest one's)
  let i = 0, t = 0, best = Infinity, limit = Infinity;
  for (let k = 1; k < points.length; k++) {
    const a = points[k - 1], b = points[k], dx = b[0] - a[0], dz = b[1] - a[1], l2 = dx * dx + dz * dz;
    const u = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / l2));
    const ex = x - (a[0] + u * dx), ez = z - (a[1] + u * dz);
    if (ex * ex + ez * ez > limit) continue;
    const dist = Math.hypot(ex, ez);
    if (i === 0 || dist < best - 1e-9) { i = k; t = u; best = dist; limit = dist * dist * (1 + 1e-9); }
  }
  const [ax, az] = points[i - 1], [bx, bz] = points[i], l = Math.hypot(bx - ax, bz - az);
  const ux = (bx - ax) / l, uz = (bz - az) / l;
  const along = (x - ax) * ux + (z - az) * uz;
  let beyond = 0;
  if (i === 1 && along < 0) beyond = -along;
  if (i === points.length - 1 && along > l) beyond = along - l;
  // Signed offset: positive on the left of travel, (uz, -ux).
  const side = (x - ax) * uz + (z - az) * -ux;
  const d = beyond > 0 ? side : (side >= 0 ? 1 : -1) * best;
  return { s: cum[i - 1] + t * l, d, dist: best, beyond };
}

export const smoothstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/**
 * Whittaker smoother: the P minimising sum w_i (P_i - y_i)^2 + lambda sum (second difference)^2,
 * solved as a symmetric pentadiagonal system. w_i > 0 everywhere; a large w pins a sample.
 */
export function whittaker(y, w, lambda) {
  const n = y.length;
  if (n < 3) return y.slice();
  // A = W + lambda D'D, banded: a0 (diag), a1 (first off), a2 (second off).
  const a0 = new Float64Array(n), a1 = new Float64Array(n), a2 = new Float64Array(n), b = new Float64Array(n);
  for (let i = 0; i < n; i++) { a0[i] = w[i]; b[i] = w[i] * y[i]; }
  for (let k = 0; k + 2 < n; k++) {
    // Row of D: [1, -2, 1] at k, k+1, k+2. D'D adds the outer product.
    const c = [1, -2, 1];
    for (let p = 0; p < 3; p++) for (let q = p; q < 3; q++) {
      const v = lambda * c[p] * c[q], i = k + p, j = k + q;
      if (i === j) a0[i] += v; else if (j - i === 1) a1[i] += v; else a2[i] += v;
    }
  }
  // Banded LDL' (Cholesky-like) for a symmetric pentadiagonal matrix.
  const d = new Float64Array(n), l1 = new Float64Array(n), l2 = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    let di = a0[i];
    if (i >= 1) di -= l1[i - 1] * l1[i - 1] * d[i - 1];
    if (i >= 2) di -= l2[i - 2] * l2[i - 2] * d[i - 2];
    d[i] = di;
    if (i + 1 < n) {
      let v = a1[i];
      if (i >= 1) v -= l1[i - 1] * l2[i - 1] * d[i - 1];
      l1[i] = v / di;
    }
    if (i + 2 < n) l2[i] = a2[i] / di;
  }
  const z = new Float64Array(n);
  for (let i = 0; i < n; i++) z[i] = b[i] - (i >= 1 ? l1[i - 1] * z[i - 1] : 0) - (i >= 2 ? l2[i - 2] * z[i - 2] : 0);
  const out = new Float64Array(n);
  for (let i = n - 1; i >= 0; i--) out[i] = z[i] / d[i] - (i + 1 < n ? l1[i] * out[i + 1] : 0) - (i + 2 < n ? l2[i] * out[i + 2] : 0);
  return Array.from(out);
}

/** Limit the grade of a profile sampled every `step` metres to `max` (m/m), keeping both ends. */
export function limitGrade(p, step, max) {
  const out = p.slice(), lim = max * step;
  for (let pass = 0; pass < 50; pass++) {
    let changed = false;
    for (let i = 1; i < out.length - 1; i++) {
      const lo = Math.max(out[i - 1], out[i + 1]) - lim, hi = Math.min(out[i - 1], out[i + 1]) + lim;
      const v = lo <= hi ? Math.min(hi, Math.max(lo, out[i])) : (out[i - 1] + out[i + 1]) / 2;
      if (Math.abs(v - out[i]) > 1e-9) { out[i] = v; changed = true; }
    }
    if (!changed) break;
  }
  return out;
}

/** Linear interpolation of a profile {step, heights} at arc length s (clamped). */
export function profileAt(profile, s) {
  const { step, heights } = profile;
  const f = Math.max(0, Math.min(heights.length - 1, s / step)), i = Math.min(heights.length - 2, Math.floor(f)), t = f - i;
  return heights[i] + (heights[i + 1] - heights[i]) * t;
}
