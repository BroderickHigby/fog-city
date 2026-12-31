// The Wharf loop as one closed path (pure): the right-hand lane line of site.mjs LOOP with rounded corners,
// resampled every STEP metres. pathAt(path, s) gives the point and direction at arc length s (wrapping).
import { LOOP, LANE, CORNER_R, STOPS } from './site.mjs';

const STEP = 0.5;

function offsetCorners(points, off) {
  // Right of travel direction (tx, tz) is (-tz, tx) in the game frame (east +x, south +z): north-facing (0,-1) gives east.
  const n = points.length, out = [];
  for (let i = 0; i < n; i++) {
    const a = points[(i - 1 + n) % n], p = points[i], b = points[(i + 1) % n];
    const d0 = norm([p[0] - a[0], p[1] - a[1]]), d1 = norm([b[0] - p[0], b[1] - p[1]]);
    const r0 = [-d0[1], d0[0]], r1 = [-d1[1], d1[0]];
    // intersection of the two offset lines
    const A = [p[0] + r0[0] * off, p[1] + r0[1] * off], B = [p[0] + r1[0] * off, p[1] + r1[1] * off];
    const den = d0[0] * d1[1] - d0[1] * d1[0];
    if (Math.abs(den) < 1e-6) { out.push(A); continue; }
    const t = ((B[0] - A[0]) * d1[1] - (B[1] - A[1]) * d1[0]) / den;
    out.push([A[0] + d0[0] * t, A[1] + d0[1] * t]);
  }
  return out;
}
const norm = ([x, z]) => { const l = Math.hypot(x, z) || 1; return [x / l, z / l]; };

/** The closed path: { pts: [[x, z]], s: [arc length], length, stops: [{ ...stop, s }] }. */
export function buildLoop() {
  const corners = offsetCorners(LOOP, LANE), n = corners.length, line = [];
  for (let i = 0; i < n; i++) {
    const a = corners[(i - 1 + n) % n], p = corners[i], b = corners[(i + 1) % n];
    const d0 = norm([p[0] - a[0], p[1] - a[1]]), d1 = norm([b[0] - p[0], b[1] - p[1]]);
    const turn = Math.acos(Math.max(-1, Math.min(1, d0[0] * d1[0] + d0[1] * d1[1])));
    if (turn < 0.12) { line.push(p); continue; }
    const t = CORNER_R * Math.tan(turn / 2), sgn = Math.sign(d0[0] * d1[1] - d0[1] * d1[0]);
    const p0 = [p[0] - d0[0] * t, p[1] - d0[1] * t];
    const c = [p0[0] - d0[1] * CORNER_R * sgn, p0[1] + d0[0] * CORNER_R * sgn];
    const a0 = Math.atan2(p0[1] - c[1], p0[0] - c[0]), k = Math.max(4, Math.ceil(turn / 0.08));
    for (let j = 0; j <= k; j++) { const ang = a0 + sgn * turn * (j / k); line.push([c[0] + Math.cos(ang) * CORNER_R, c[1] + Math.sin(ang) * CORNER_R]); }
  }
  // resample
  const seg = line.map((p, i) => [p, line[(i + 1) % line.length]]);
  const total = seg.reduce((s, [a, b]) => s + Math.hypot(b[0] - a[0], b[1] - a[1]), 0);
  const N = Math.round(total / STEP), pts = [], ss = [];
  let si = 0, acc = 0;
  for (let k = 0; k < N; k++) {
    const want = (k * total) / N;
    while (si < seg.length - 1 && acc + Math.hypot(seg[si][1][0] - seg[si][0][0], seg[si][1][1] - seg[si][0][1]) < want) { acc += Math.hypot(seg[si][1][0] - seg[si][0][0], seg[si][1][1] - seg[si][0][1]); si++; }
    const [a, b] = seg[si], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, f = (want - acc) / L;
    pts.push([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]); ss.push(want);
  }
  const path = { pts, s: ss, length: total, step: total / N };
  path.stops = STOPS.map((st) => ({ ...st, s: nearestS(path, ...st.at) }));
  return path;
}

/** Point, unit tangent and curvature-free heading at arc length s (wraps round the loop). */
export function pathAt(path, s) {
  const L = path.length, u = (((s % L) + L) % L) / path.step, i = Math.floor(u) % path.pts.length, j = (i + 1) % path.pts.length, f = u - Math.floor(u);
  const a = path.pts[i], b = path.pts[j], tx = b[0] - a[0], tz = b[1] - a[1], l = Math.hypot(tx, tz) || 1;
  return { x: a[0] + tx * f, z: a[1] + tz * f, tx: tx / l, tz: tz / l, heading: Math.atan2(tx / l, -tz / l) };
}
/** Arc length of the loop point nearest (x, z), and its distance. */
export function nearestS(path, x, z) { return nearest(path, x, z).s; }
export function nearest(path, x, z) {
  let best = Infinity, k = 0;
  for (let i = 0; i < path.pts.length; i++) { const d = (path.pts[i][0] - x) ** 2 + (path.pts[i][1] - z) ** 2; if (d < best) { best = d; k = i; } }
  return { s: path.s[k], dist: Math.sqrt(best), i: k };
}
/** Signed distance from a to b going forward round the loop, in [0, L). */
export const ahead = (path, a, b) => (((b - a) % path.length) + path.length) % path.length;
/** How sharply the path turns near s (radians per metre, averaged over 6 m). */
export function bendAt(path, s) {
  const p = pathAt(path, s - 3), q = pathAt(path, s + 3);
  return Math.acos(Math.max(-1, Math.min(1, p.tx * q.tx + p.tz * q.tz))) / 6;
}
