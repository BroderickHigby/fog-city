// Each street's own profile: the height of its middle and its fall across, every 5 m (bake.mjs).
import { arcLengths, pointAt, smoothstep } from '../marine-drive/corridor.mjs';

export const TILT = .02;   // steepest fall across, away from a corner (a real street drains at .02)
const SIGMA = 9, ROUND = 3; // smoothing along the street; rounding of the line itself (m)
const SPACING = 5;

/** `edges`: every street on the ground; `base(x, z)`: the surveyed ground. Returns id -> {half, points}. */
export function solveStreets(edges, base) {
  const all = splitCrossings(edges).map(e => {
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
      const u = 1 - smoothstep(ta * .6, ta + 14, s), v = smoothstep(r.len - tb - 14, r.len - tb * .6, s), k = Math.max(1, u + v);
      r.m[i] = r.m[i] * (1 - (u + v) / k) + (ma * u + mb * v) / k;
      // ... and the crossing street is one plane from curb to curb: this street climbs behind it.
      const f = 1 - smoothstep(ta, ta + 20, s), g = smoothstep(r.len - tb - 20, r.len - tb, s), q = Math.max(1, f + g);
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
    out.set(r.e.id, { half: r.half, points, a: r.e.a, b: r.e.b });
  }
  couple(out);
  return out;
}

// A street that crosses another without a corner (a bridge over a cut, in the real city) has one here: the
// ground has one height there. Both are cut in two at that point; the parts are called 'c1', 'c1/1', ...
function splitCrossings(edges) {
  const cells = new Map(), cuts = new Map();
  const cross = (e, i, f, k) => {
    if (e === f || e.a === f.a && e.b === f.b) return;
    const [ax, az] = e.points[i - 1], [bx, bz] = e.points[i], [cx, cz] = f.points[k - 1], [dx, dz] = f.points[k];
    const ux = bx - ax, uz = bz - az, vx = dx - cx, vz = dz - cz, det = ux * vz - uz * vx;
    if (Math.abs(det) < 1e-6) return;
    const t = ((cx - ax) * vz - (cz - az) * vx) / det, s = ((cx - ax) * uz - (cz - az) * ux) / det;
    if (t < 0 || t > 1 || s < 0 || s > 1) return;
    const x = ax + ux * t, z = az + uz * t, sharp = Math.abs(det) / Math.hypot(ux, uz) / Math.hypot(vx, vz);
    const far = q => [q.points[0], q.points.at(-1)].every(p => Math.hypot(p[0] - x, p[1] - z) > 8);
    if (sharp < .4 || !far(e) || !far(f)) return;
    const node = 'x:' + [e.id, f.id].sort().join(':');
    for (const [q, n, u] of [[e, i, t], [f, k, s]]) { const l = cuts.get(q) ?? []; if (!l.some(c => c.node === node)) l.push({ at: n - 1 + u, node, p: [x, z] }); cuts.set(q, l); }
  };
  for (const e of edges) for (let i = 1; i < e.points.length; i++) {
    const [ax, az] = e.points[i - 1], [bx, bz] = e.points[i], seen = new Set();
    for (let x = Math.floor(Math.min(ax, bx) / 50); x <= Math.floor(Math.max(ax, bx) / 50); x++) for (let z = Math.floor(Math.min(az, bz) / 50); z <= Math.floor(Math.max(az, bz) / 50); z++) {
      const key = x + ',' + z, list = cells.get(key) ?? [];
      for (const o of list) if (!seen.has(o)) { seen.add(o); cross(e, i, o.f, o.k); }
      list.push({ f: e, k: i }); cells.set(key, list);
    }
  }
  return edges.flatMap(e => {
    const list = cuts.get(e); if (!list) return [e];
    list.sort((a, b) => a.at - b.at);
    const parts = []; let points = [e.points[0]], from = 1, a = e.a;
    for (const c of [...list, null]) {
      const to = c ? Math.ceil(c.at) - 1 : e.points.length - 1;
      while (from <= to) points.push(e.points[from++]);
      if (c) points.push(c.p);
      parts.push({ ...e, id: e.id + (parts.length ? '/' + parts.length : ''), a, b: c?.node ?? e.b, points });
      if (c) { points = [c.p]; a = c.node; }
    }
    return parts;
  });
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

// Where two roadways lie over each other (two halves drawn wider than the room between them, streets that meet
// at a sharp angle, a street over a cut) they share one surface: there is one ground, and no bridge in it. Side by
// side without touching, up to ONE metres apart in height they come level, and from TWO on they stay two levels.
// What this moves is smoothed along the streets, through their corners.
const ONE = 1.5, TWO = 2.6, ROUNDS = 160, HOLD = .7;
// (a wall between them needs ROOM metres; with less they come level however far apart they are)
const ROOM = [2.6, 4.5];
function couple(streets) {
  const cells = new Map(), key = (x, z) => Math.floor(x / 25) * 4096 + Math.floor(z / 25), flat = [], runs = [];
  for (const [id, q] of streets) {
    const first = flat.length;
    q.points.forEach((p, i) => {
      const a = q.points[Math.max(0, i - 1)], b = q.points[Math.min(q.points.length - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      const s = { i: flat.length, id, half: q.half, x: p[0], z: p[1], dx: (b[0] - a[0]) / l, dz: (b[1] - a[1]) / l, l, first, last: first + q.points.length - 1 };
      flat.push(s);
      const k = key(s.x, s.z); if (!cells.has(k)) cells.set(k, []); cells.get(k).push(s);
    });
    runs.push({ q, first, last: flat.length - 1 });
  }
  const n = flat.length, y0 = new Float64Array(n), m0 = new Float64Array(n), y = new Float64Array(n), m = new Float64Array(n);
  for (const { q, first } of runs) q.points.forEach((p, i) => { y0[first + i] = p[2]; m0[first + i] = p[3]; });
  const pairs = [];
  for (const s of flat) for (let i = -1; i <= 1; i++) for (let k = -1; k <= 1; k++) for (const o of cells.get(key(s.x + i * 25, s.z + k * 25)) ?? []) {
    if (o.id === s.id) continue;
    const px = s.x - o.x, pz = s.z - o.z, along = px * o.dx + pz * o.dz, left = px * o.dz - pz * o.dx, side = Math.abs(left);
    const dot = s.dx * o.dx + s.dz * o.dz, over = o.half + s.half * Math.abs(dot) - side;
    if (Math.abs(along) > 2.6 || over < (Math.abs(dot) > .9 ? -ROOM[1] : -1.5)) continue;
    // (seen on o's plane: height there, and o's fall across s)
    pairs.push({ s, o, along, left, dot, turn: o.dx * s.dz - o.dz * s.dx, on: Math.abs(dot) > .9 ? 1 - smoothstep(ROOM[0], ROOM[1], -over) : smoothstep(0, 1.5, over),
      beside: Math.abs(dot) > .9 && side > 2 && over > -1.5 });
  }
  const near = new Set(pairs.map(p => p.s.id));
  const ends = new Map();
  for (const r of runs) for (const [node, i] of [[r.q.a, r.first], [r.q.b, r.last]]) ends.set(node, [...ends.get(node) ?? [], i]);
  // Streets a few corners away from an overlap can move a little too; the others are left out.
  const active = new Set(near);
  for (let k = 0; k < 4; k++) {
    const nodes = new Set(); for (const id of active) { const q = streets.get(id); nodes.add(q.a).add(q.b); }
    for (const [id, q] of streets) if (nodes.has(q.a) || nodes.has(q.b)) active.add(id);
  }
  const live = runs.filter(r => active.has(flat[r.first].id)), sum = new Float64Array(n), tilt = new Float64Array(n), w = new Float64Array(n);
  const shared = [...ends.values()].filter(l => l.length > 1);
  for (let round = 0; round < ROUNDS; round++) {
    for (const a of [y, m]) {
      for (const { first, last } of live) {
        let before = a[first];
        for (let i = first + 1; i < last; i++) { const now = a[i]; a[i] = (before + 2 * now + a[i + 1]) / 4 * (a === m ? HOLD : 1); before = now; }
      }
    }
    for (const l of shared) {
      let v = 0; for (const i of l) { const inner = i === flat[i].first ? Math.min(i + 1, flat[i].last) : i - 1; v += (y[i] + y[inner]) / 2; }
      for (const i of l) y[i] = v / l.length;
    }
    sum.fill(0); tilt.fill(0); w.fill(1);
    for (const { s, o, along, left, dot, turn, on, beside } of pairs) {
      const a = Math.max(o.first, o.i - 1), b = Math.min(o.last, o.i + 1), grade = (y0[b] + y[b] - y0[a] - y[a]) / o.l, fall = m0[o.i] + m[o.i];
      const gap = y0[o.i] + y[o.i] + grade * along + fall * left - y0[s.i] - y[s.i];
      const share = Math.max(on, beside ? 1 - smoothstep(ONE, TWO, Math.abs(gap)) : 0);
      if (!share) continue;
      sum[s.i] += share * gap; w[s.i] += share;
      // o's gradient along s's left (dz, -dx)
      tilt[s.i] += share * (fall * dot + grade * turn - m0[s.i] - m[s.i]);
    }
    for (let i = 0; i < n; i++) if (w[i] > 1) { y[i] += sum[i] / w[i]; m[i] += tilt[i] / w[i]; }
  }
  for (const { q, first } of runs) {
    q.moved = 0;
    q.points.forEach((p, i) => { p[2] += y[first + i]; p[3] += m[first + i]; q.moved = Math.max(q.moved, Math.abs(y[first + i]), 5 * Math.abs(m[first + i])); });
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
