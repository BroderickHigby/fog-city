// Each street's own profile: the height of its middle and its fall across, every 5 m (bake.mjs).
import { arcLengths, pointAt, smoothstep } from '../marine-drive/corridor.mjs';

export const TILT = .02;   // steepest fall across, away from a corner (a real street drains at .02)
const SIGMA = 9, ROUND = 3; // smoothing along the street; rounding of the line itself (m)
const SPACING = 5;

/** `edges`: every street on the ground; `base(x, z)`: the surveyed ground. Returns id -> {half, points}. */
export function solveStreets(edges, base) {
  const all = edges.map(e => {
    const cum = arcLengths(e.points);
    return { e, cum, len: cum.at(-1), half: e.widthM / 2 };
  }).filter(r => r.len > 1);
  for (const r of all) measure(r, base);
  // Every corner has one height; each street that meets there leaves it on a plane (gx, gz).
  const corners = new Map();
  for (const r of all) for (const end of ['a', 'b']) {
    const i = end === 'a' ? 0 : r.n - 1, k = Math.min(r.n - 1, 12), out = end === 'a' ? 1 : -1;
    const p = pointAt(r.e.points, r.cum, end === 'a' ? 0 : r.len);
    // (seen from the corner: direction, climb along it, and rise to its left)
    const leg = { r, end, dx: p.dx * out, dz: p.dz * out, c: r.c[i], climb: (r.c[i + out * k] - r.c[i]) / (k * r.len / (r.n - 1)), left: r.m[i] * out };
    const id = r.e[end]; corners.set(id, [...corners.get(id) ?? [], leg]);
  }
  for (const legs of corners.values()) meet(legs);
  const out = new Map();
  for (const r of all) {
    const A = corners.get(r.e.a).find(l => l.r === r && l.end === 'a'), B = corners.get(r.e.b).find(l => l.r === r && l.end === 'b');
    const da = A.y - r.c[0], db = B.y - r.c.at(-1);
    const p0 = pointAt(r.e.points, r.cum, 0), p1 = pointAt(r.e.points, r.cum, r.len);
    const ma = A.gx * p0.dz - A.gz * p0.dx, mb = B.gx * p1.dz - B.gz * p1.dx;
    const ease = Math.min(40, r.len / 2);
    // The fall across turns into the crossing street's hill between that street's curb and 9 m before it.
    const ta = A.wide, tb = B.wide;
    for (let i = 0; i < r.n; i++) {
      const s = r.len * i / (r.n - 1);
      r.c[i] += da * (1 - smoothstep(0, ease, s)) + db * smoothstep(r.len - ease, r.len, s);
      const u = 1 - smoothstep(ta * .6, ta + 9, s), v = smoothstep(r.len - tb - 9, r.len - tb * .6, s), k = Math.max(1, u + v);
      r.m[i] = r.m[i] * (1 - (u + v) / k) + (ma * u + mb * v) / k;
      // ... and the crossing street is one plane from curb to curb: this street climbs behind it.
      const f = 1 - smoothstep(ta, ta + 14, s), g = smoothstep(r.len - tb - 14, r.len - tb, s), q = Math.max(1, f + g);
      r.c[i] = r.c[i] * (1 - (f + g) / q) + (f * (A.y + (A.gx * p0.dx + A.gz * p0.dz) * s) + g * (B.y - (B.gx * p1.dx + B.gz * p1.dz) * (r.len - s))) / q;
    }
    const read = (a, s) => { const f = Math.min(r.n - 1.001, Math.max(0, s / r.len * (r.n - 1))), i = Math.floor(f); return a[i] + (a[i + 1] - a[i]) * (f - i); };
    const n = Math.max(1, Math.round(r.len / SPACING)), points = [];
    for (let i = 0; i <= n; i++) {
      const s = r.len * i / n;
      // (the mean of the line a few metres each way: a corner in it is no corner in the street)
      const w = Math.min(ROUND, s, r.len - s), q = [-w, 0, w].map(d => pointAt(r.e.points, r.cum, s + d));
      points.push([(q[0].x + q[1].x + q[2].x) / 3, (q[0].z + q[1].z + q[2].z) / 3, read(r.c, s), read(r.m, s)]);
    }
    out.set(r.e.id, { half: r.half, points });
  }
  for (let i = 0; i < 6; i++) couple(out);
  return out;
}

/** The height and planes of one corner. `wide`: how far the crossing street reaches into this one. */
function meet(legs) {
  const set = (l, x, z, climb, left) => { l.gx = climb * x + left * z; l.gz = climb * z - left * x; };
  const others = l => Math.max(0, ...legs.filter(o => o !== l).map(o => o.r.half));
  // The two legs that lie most in line are the street that goes through.
  let one = null, two = null, line = -.85;
  for (const a of legs) for (const b of legs) if (a !== b && a.dx * b.dx + a.dz * b.dz < line) { line = a.dx * b.dx + a.dz * b.dz; one = a; two = b; }
  if (legs.length === 2) [one, two] = legs;
  const rest = legs.filter(l => l !== one && l !== two);
  const crossing = rest.some(a => rest.some(b => a !== b && a.dx * b.dx + a.dz * b.dz < -.7));
  if (one && !crossing) {
    // A street that goes on, alone or with side streets: it stays level across, and they meet it so.
    const y = (one.c + two.c) / 2, climb = (one.climb - two.climb) / 2, left = (one.left - two.left) / 2;
    for (const l of legs) { l.y = y; l.wide = 0; }
    set(one, one.dx, one.dz, climb, left); set(two, two.dx, two.dz, -climb, -left);
    if (!rest.length) return;
    const dx = one.dx - two.dx, dz = one.dz - two.dz, n = Math.hypot(dx, dz);
    for (const l of rest) { set(l, dx / n, dz / n, climb, left); l.wide = Math.max(one.r.half, two.r.half); }
    return;
  }
  let xx = 0, xz = 0, zz = 0, x = 0, z = 0;
  const put = (dx, dz, slope, w) => { xx += w * dx * dx; xz += w * dx * dz; zz += w * dz * dz; x += w * dx * slope; z += w * dz * slope; };
  for (const l of legs) { put(l.dx, l.dz, l.climb, 1); put(l.dz, -l.dx, l.left, .15); }
  const det = xx * zz - xz * xz, y = legs.reduce((v, l) => v + l.c, 0) / legs.length;
  for (const l of legs) { l.y = y; l.gx = (x * zz - z * xz) / det; l.gz = (z * xx - x * xz) / det; l.wide = others(l); }
}

// The two halves of a divided street, drawn wider than the room between them, share one surface: up to
// ONE metres apart in height they come level with each other, and from TWO on they stay two levels.
const ONE = 1, TWO = 2.2;
function couple(streets) {
  const cells = new Map(), key = (x, z) => Math.floor(x / 25) * 4096 + Math.floor(z / 25);
  const flat = [];
  for (const [id, q] of streets) q.points.forEach((p, i) => {
    const a = q.points[Math.max(0, i - 1)], b = q.points[Math.min(q.points.length - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const s = { id, p, q, dx: (b[0] - a[0]) / l, dz: (b[1] - a[1]) / l, grade: (b[2] - a[2]) / l, y: p[2], sum: p[2], w: 1 };
    flat.push(s);
    const k = key(p[0], p[1]); if (!cells.has(k)) cells.set(k, []); cells.get(k).push(s);
  });
  const touched = new Set();
  for (const s of flat) for (let i = -1; i <= 1; i++) for (let k = -1; k <= 1; k++) for (const o of cells.get(key(s.p[0] + i * 25, s.p[1] + k * 25)) ?? []) {
    if (o.id === s.id) continue;
    const px = s.p[0] - o.p[0], pz = s.p[1] - o.p[1], along = px * o.dx + pz * o.dz, side = Math.abs(px * o.dz - pz * o.dx);
    if (Math.abs(along) > 2.6 || side > s.q.half + o.q.half + 1.5 || side < 2 || Math.abs(s.dx * o.dx + s.dz * o.dz) < .9) continue;
    const there = o.y + o.grade * along, gap = there - s.y;
    s.sum += s.y + gap * (1 - smoothstep(ONE, TWO, Math.abs(gap))); s.w++; touched.add(s.id);
  }
  for (const s of flat) s.p[2] = s.sum / s.w;
  // (smooth again along the street, its ends stay)
  for (const id of touched) {
    const pts = streets.get(id).points, y = pts.map(p => p[2]);
    for (let i = 1; i < y.length - 1; i++) pts[i][2] = (y[i - 1] + 2 * y[i] + y[i + 1]) / 4;
  }
}

// Of the two halves of the roadway the one that lies flatter is the pavement, the other has the hill on it.
function measure(r, base) {
  const n = Math.max(2, Math.ceil(r.len) + 1), c = [], m = [];
  for (let i = 0; i < n; i++) {
    const p = pointAt(r.e.points, r.cum, r.len * i / (n - 1));
    const h = d => base(p.x + p.dz * d, p.z - p.dx * d), w = Math.max(1, r.half - .3), h0 = h(0);
    let sum = 0, cs = 0, ms = 0;
    for (const s of [-1, 1]) {
      const slope = (h(s * w) - h0) / (s * w), mid = (h(s * w * .2) + h(s * w * .5)) / 2;
      const tilt = Math.max(-TILT, Math.min(TILT, slope)), g = 1 / (Math.abs(slope) + .03) ** 2;
      sum += g; cs += g * (mid - s * w * .35 * tilt); ms += g * tilt;
    }
    c.push(cs / sum); m.push(ms / sum);
  }
  const G = Array.from({ length: 28 }, (_, d) => Math.exp(-d * d / (2 * SIGMA * SIGMA)));
  const blur = a => a.map((_, i) => {
    let w = 0, v = 0;
    for (let j = Math.max(0, i - 27); j <= Math.min(n - 1, i + 27); j++) { const g = G[Math.abs(i - j)]; w += g; v += g * a[j]; }
    return v / w;
  });
  r.n = n; r.c = blur(c); r.m = blur(m);
}
