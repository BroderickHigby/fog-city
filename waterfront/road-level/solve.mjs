// Each street's own profile: the height of its middle and its fall across, every 5 m (bake.mjs).
import { arcLengths, pointAt, smoothstep } from '../marine-drive/corridor.mjs';

export const TILT = .02;   // steepest fall across, away from a corner (a real street drains at .02)
const SETTLED = 3;        // stations from a corner over which a settled street's climb is read
const SIGMA = 9, ROUND = 3; // smoothing along the street; rounding of the line itself (m)
const SPACING = 5;

/**
 * `edges`: every street on the ground; `base(x, z)`: the surveyed ground; `keep(id, x, z, dx, dz)`: what must stay there
 * (keeps.mjs): GROUND, all of it, CREST_KEPT, the hill along the middle of the street,
 * CREST_KEPT + .8, the same with a top that is sharper by the mean of .8 m on each side, or nothing. `driven(x, z)`: the
 * ground with the race courses' own grades, on which the jumps were set. Returns id -> {half, points}.
 */
export const GROUND = 1, CREST_KEPT = 2;
export function solveStreets(edges, base, keep = () => 0, driven = base) {
  const all = splitCrossings(edges).map(e => {
    const cum = arcLengths(e.points);
    return { e, cum, len: cum.at(-1), half: e.widthM / 2 };
  }).filter(r => r.len > 1);
  for (const r of all) { measure(r, base); r.was = [r.c, r.m]; }
  // (twice: where the smaller streets have settled they climb a corner otherwise than the ground did, and it lies as they do)
  const settled = level(all, base, keep, driven);
  return level(all, base, keep, driven, settled);
}

function level(all, base, keep, driven, settled) {
  for (const r of all) { r.c = [...r.was[0]]; r.m = [...r.was[1]]; }
  // Every corner has one height; each street that meets there leaves it on a plane (gx, gz).
  const corners = new Map();
  for (const r of all) for (const end of ['a', 'b']) {
    const i = end === 'a' ? 0 : r.n - 1, k = Math.min(r.n - 1, 12), out = end === 'a' ? 1 : -1;
    const p = pointAt(r.e.points, r.cum, end === 'a' ? 0 : r.len);
    // (seen from the corner: direction, climb along it, and rise to its left)
    const leg = { r, end, dx: p.dx * out, dz: p.dz * out, c: r.c[i], climb: (r.c[i + out * k] - r.c[i]) / (k * r.len / (r.n - 1)), left: r.m[i] * out };
    if (settled && !PULL[r.e.kind]) { const q = settled.get(r.e.id).points, j = end === 'a' ? 0 : q.length - 1, h = Math.min(SETTLED, q.length - 1), t = q[j + out * h]; leg.climb = (t[2] - q[j][2]) / (h * r.len / (q.length - 1)); }
    const id = r.e[end]; corners.set(id, [...corners.get(id) ?? [], leg]);
  }
  for (const [id, legs] of corners) meet(legs, THROUGH[id]);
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
      const f = 1 - smoothstep(ta, ta + 6, s), g = smoothstep(r.len - tb - 6, r.len - tb, s), q = Math.max(1, f + g);
      r.c[i] = r.c[i] * (1 - (f + g) / q) + (f * (A.y + (A.gx * p0.dx + A.gz * p0.dz) * s) + g * (B.y - (B.gx * p1.dx + B.gz * p1.dz) * (r.len - s))) / q;
    }
    const read = (a, s) => { const f = Math.min(r.n - 1.001, Math.max(0, s / r.len * (r.n - 1))), i = Math.floor(f); return a[i] + (a[i + 1] - a[i]) * (f - i); };
    const n = Math.max(1, Math.round(r.len / SPACING)), points = [], held = [];
    for (let i = 0; i <= n; i++) {
      const s = r.len * i / n;
      // (the mean of the line a few metres each way: a corner in it is no corner in the street)
      const w = Math.min(ROUND, s, r.len - s), q = [-w, 0, w].map(d => pointAt(r.e.points, r.cum, s + d));
      points.push([(q[0].x + q[1].x + q[2].x) / 3, (q[0].z + q[1].z + q[2].z) / 3, read(r.c, s), read(r.m, s)]);
      // (in a corner: on its plane, rise over the corner's own height)
      const L = i === 0 || s < ta && s <= r.len - s ? [A, p0, r.e.a] : i === n || r.len - s < tb ? [B, p1, r.e.b] : null;
      if (L) held.push({ i, node: L[2], rise: L[0].wide ? L[0].gx * (points[i][0] - L[1].x) + L[0].gz * (points[i][1] - L[1].z) : 0, end: i === 0 || i === n, side: L[0].side });
    }
    // (a large street bends sharply only where its two halves meet at a corner, which has its own plane)
    if (!PULL[r.e.kind]) landings(r, points, held);
    const crest = (k, s) => sharp(driven, pointAt(r.e.points, r.cum, s), k - CREST_KEPT);
    const kept = points.map(([x, z], i) => {
      const a = points[Math.max(0, i - 1)], b = points[Math.min(n, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      return keep(r.e.id.split('/')[0], x, z, (b[0] - a[0]) / l, (b[1] - a[1]) / l);
    });
    kept.forEach((k, i) => { if (k) points[i][2] = k === GROUND ? base(points[i][0], points[i][1]) : crest(k, r.len * i / n); });
    // (between two stations of a kept crest there is one more)
    const mid = points.slice(1).map((p, i) => {
      if (kept[i] < CREST_KEPT || kept[i + 1] < CREST_KEPT) return null;
      const s = r.len * (i + .5) / n, q = pointAt(r.e.points, r.cum, s);
      return [q.x, q.z, crest(kept[i], s), (points[i][3] + p[3]) / 2];
    });
    out.set(r.e.id, { half: r.half, pull: PULL[r.e.kind] ?? 1, crest: r.e.kind === 'arterial' || r.e.raced ? FAST : CREST, points, was: points.map((_, i) => read(r.was[0], r.len * i / n)), held, kept, mid, a: r.e.a, b: r.e.b });
  }
  settle(out);
  return out;
}

// Inside a sharp bend on a hill the curb climbs in a few metres what the street climbs in ten, so the lanes there
// would tilt. Such a bend is a landing, as streets on real hills have: one plane with a gentle climb (LANDING).
const LANDING = .035, SHARP = Math.cos(.6);
function landings(r, points, held) {
  const taken = new Set(held.map(h => h.i)), dir = s => pointAt(r.e.points, r.cum, Math.max(0, Math.min(r.len, s))), n = points.length - 1, step = r.len / n;
  const turn = i => { const a = dir(i * step - r.half - 1), b = dir(i * step + r.half + 1); return a.dx * b.dx + a.dz * b.dz; };
  for (let i = 1; i < n; i++) {
    const t = turn(i); if (t > SHARP || taken.has(i) || turn(i - 1) < t || turn(i + 1) < t) continue;
    const reach = Math.max(1, Math.round((r.half + 1) / step)), a = dir(i * step - r.half - 1), b = dir(i * step + r.half + 1), l = Math.hypot(a.dx + b.dx, a.dz + b.dz) || 1;
    const lo = Math.max(1, i - reach), hi = Math.min(n - 1, i + reach), climb = (points[hi][2] - points[lo][2]) / ((hi - lo) * step || 1);
    if (Math.abs(climb) < LANDING) continue;
    const g = Math.sign(climb) * LANDING, gx = g * (a.dx + b.dx) / l, gz = g * (a.dz + b.dz) / l;
    for (let k = lo; k <= hi; k++) {
      if (taken.has(k)) continue;
      const p = points[k], u = points[Math.max(0, k - 1)], v = points[Math.min(n, k + 1)], w = Math.hypot(v[0] - u[0], v[1] - u[1]) || 1;
      p[3] = gx * (v[1] - u[1]) / w - gz * (v[0] - u[0]) / w;
      held.push({ i: k, node: 'b:' + r.e.id + ':' + i, rise: gx * (p[0] - points[i][0]) + gz * (p[1] - points[i][1]), end: false }); taken.add(k);
    }
  }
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
  // A street that ends on another one's roadway without a corner there (an alley, drawn a little short) meets it all the same.
  const ends = new Map(), joined = new Map();
  for (const e of edges) for (const n of [e.a, e.b]) ends.set(n, (ends.get(n) ?? 0) + 1);
  for (const e of edges) for (const end of ['a', 'b']) {
    if (ends.get(e[end]) > 1 || e.points.length < 2) continue;
    const [p, q] = end === 'a' ? e.points : [e.points.at(-1), e.points.at(-2)], out = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
    let best = null;
    for (let x = -1; x <= 1; x++) for (let z = -1; z <= 1; z++) for (const { f, k } of cells.get((Math.floor(p[0] / 50) + x) + ',' + (Math.floor(p[1] / 50) + z)) ?? []) {
      if (f === e) continue;
      const [cx, cz] = f.points[k - 1], vx = f.points[k][0] - cx, vz = f.points[k][1] - cz, v = Math.hypot(vx, vz) || 1;
      const t = Math.max(0, Math.min(1, ((p[0] - cx) * vx + (p[1] - cz) * vz) / v / v)), at = [cx + vx * t, cz + vz * t], d = Math.hypot(at[0] - p[0], at[1] - p[1]);
      const sharp = Math.abs((q[0] - p[0]) * vz - (q[1] - p[1]) * vx) / out / v;
      if (d < f.widthM / 2 && sharp > .4 && (!best || d < best.d)) best = { d, f, at: k - 1 + t, p: at };
    }
    if (!best || [best.f.points[0], best.f.points.at(-1)].some(c => Math.hypot(c[0] - best.p[0], c[1] - best.p[1]) <= 8)) continue;
    const node = 'e:' + e.id + end, l = cuts.get(best.f) ?? [];
    l.push({ at: best.at, node, p: best.p }); cuts.set(best.f, l); joined.set(e, { ...joined.get(e), [end]: node });
  }
  return edges.flatMap(e0 => {
    const list = cuts.get(e0), e = joined.has(e0) ? { ...e0, ...joined.get(e0) } : e0; if (!list) return [e];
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

// Two crossings 30 m apart on a hill, under the wharf race: a corner's climb is read from the smoothed line of one block, which on so
// short a block is too gentle, so the street between them dipped twice and threw a fast car. North Point Street's climb to the west there:
const THROUGH = { n25573000: ['North Point St', .05], n25575000: ['North Point St', .06] };
/** The height and planes of one corner. `wide`: how far the crossing street reaches into this one. */
function meet(legs, through) {
  const set = (l, x, z, climb, left) => { l.gx = climb * x + left * z; l.gz = climb * z - left * x; };
  const others = l => Math.max(0, ...legs.filter(o => o !== l).map(o => o.r.half));
  if (through) for (const l of legs) if (l.r.e.name === through[0]) l.climb = l.dx < 0 ? through[1] : -through[1];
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
    for (const l of rest) { set(l, dx / n, dz / n, climb, left); l.wide = Math.max(one.r.half, two.r.half); l.side = true; }
    return;
  }
  let xx = 0, xz = 0, zz = 0, x = 0, z = 0;
  const put = (dx, dz, slope, w) => { xx += w * dx * dx; xz += w * dx * dz; zz += w * dz * dz; x += w * dx * slope; z += w * dz * slope; };
  // (a larger street hardly bends for a smaller one that crosses it)
  const w = l => (l.r.e.name === through?.[0] ? 8 : 1) / (PULL[l.r.e.kind] ?? 1), all = legs.reduce((v, l) => v + w(l), 0);
  for (const l of legs) { put(l.dx, l.dz, l.climb, w(l)); put(l.dz, -l.dx, l.left, .15 * w(l)); }
  const det = xx * zz - xz * xz, y = legs.reduce((v, l) => v + w(l) * l.c, 0) / all;
  for (const l of legs) { l.y = y; l.gx = (x * zz - z * xz) / det; l.gz = (z * xx - x * xz) / det; l.wide = others(l); }
}

// Then all streets settle together, a little at a time, under four rules.
// 1. Where two roadways lie over each other (two halves drawn wider than the room between them, streets that
//    meet at a sharp angle) they share one surface: there is one ground, and no bridge in it. Side by side they need
//    ROOM metres for a wall between them; with less they come level, unless one is FAR above the other (a cliff). With more, up to
//    ONE metres apart in height they come level, and from TWO on they stay two levels.
// 2. A corner moves as one piece, with every street up to the curb it crosses.
// 3. No street breaks over its hill faster than CREST (a change in grade per metre: 3% in 5 m), so that a car
//    stays on it up to 90 mph and a crossing is a smooth rise. The large streets and those of a race (`raced`) are FAST: 1% in 5 m, for 150 mph.
// 4. No street climbs much steeper than it did (STEEPER, over its own hill or over GENTLE): where a street runs beside a much
//    higher one the two stay two levels, rather than one with a hump in it. Of two streets the larger one stays and the smaller one moves (PULL).
// 5. Everything else is drawn back to the surveyed hill (HOME per sweep). What is kept does not move at all.
const ONE = 1.5, TWO = 2.6, FAR = 4, ROOM = [2.6, 4.5], SWEEPS = 500, HOME = .01, SIDE = .1;
const STEEPER = .03, GENTLE = .1, PULL = { arterial: .15, collector: .4 };
export const CREST = .006, FAST = .002;
function settle(streets) {
  const cells = new Map(), key = (x, z) => Math.floor(x / 25) * 4096 + Math.floor(z / 25), flat = [], runs = [], corners = new Map();
  for (const [id, q] of streets) {
    const first = flat.length, last = first + q.points.length - 1;
    q.points.forEach((p, i) => {
      const a = q.points[Math.max(0, i - 1)], b = q.points[Math.min(q.points.length - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      const s = { i: flat.length, id, half: q.half, x: p[0], z: p[1], dx: (b[0] - a[0]) / l, dz: (b[1] - a[1]) / l, first, last };
      flat.push(s);
      const k = key(s.x, s.z); if (!cells.has(k)) cells.set(k, []); cells.get(k).push(s);
    });
    runs.push({ q, first, last });
    for (const h of q.held) corners.set(h.node, [...corners.get(h.node) ?? [], { i: first + h.i, rise: h.rise, end: h.end }]);
  }
  const n = flat.length, home = new Float64Array(n), y = new Float64Array(n), m = new Float64Array(n), held = new Uint8Array(n), free = new Float64Array(n).fill(1);
  for (const { q, first } of runs) q.points.forEach((p, i) => { home[first + i] = y[first + i] = p[2]; m[first + i] = p[3]; if (q.kept[i]) free[first + i] = 0; });
  // (a side street climbs or falls to the street that goes on past it, which hardly moves for it)
  for (const { q, first } of runs) for (const h of q.held) if (h.side && free[first + h.i]) free[first + h.i] = SIDE;
  for (const l of corners.values()) if (l.length > 1) for (const { i } of l) held[i] = 1;
  // (does the corner that holds station a hold street o too? Then the corner says how they meet)
  const together = (a, o) => held[a] && streets.get(flat[a].id).held.some(h => h.i === a - flat[a].first && [streets.get(flat[o].id).a, streets.get(flat[o].id).b].includes(h.node));
  const gap = (a, b) => Math.hypot(flat[a].x - flat[b].x, flat[a].z - flat[b].z) || 1;

  // 1. (the other street's height beside this station, between two of its own stations)
  const nearest = new Map(), fall = new Float64Array(n), many = new Float64Array(n);
  for (const s of flat) for (let i = -1; i <= 1; i++) for (let k = -1; k <= 1; k++) for (const o of cells.get(key(s.x + i * 25, s.z + k * 25)) ?? []) {
    if (o.id === s.id) continue;
    // (straight across means across both: where one bends away, a line across that one alone would tie two places of the other to one height)
    const px = s.x - o.x, pz = s.z - o.z, dot = s.dx * o.dx + s.dz * o.dz, way = dot < 0 ? -1 : 1, mid = Math.sqrt(2 + 2 * Math.abs(dot));
    const mx = (o.dx + way * s.dx) / mid, mz = (o.dz + way * s.dz) / mid, along = px * mx + pz * mz, left = px * mz - pz * mx;
    const over = o.half + s.half * Math.abs(dot) - Math.abs(left);
    if (Math.abs(along) > 2.6 || Math.abs(dot) < .7 || over < -ROOM[1] || together(s.i, o.i) || together(o.i, s.i)) continue;
    const next = Math.max(o.first, Math.min(o.last, o.i + (along < 0 ? -1 : 1))), t = next === o.i ? 0 : Math.min(1, Math.abs(along) / gap(o.i, next) / (mid / 2));
    const high = Math.abs(y[o.i] + (y[next] - y[o.i]) * t - y[s.i]);
    const parallel = Math.abs(dot) > .9, share = (1 - smoothstep(FAR, FAR + 2, high)) * Math.max(parallel ? 1 - smoothstep(ROOM[0], ROOM[1], -over) : smoothstep(-.5, 1, over),
      parallel && over > -1.5 ? 1 - smoothstep(ONE, TWO, high) : 0);
    if (share < .01) continue;
    // (the nearest station of that street only: a bend would show several)
    const k2 = s.i + ' ' + o.id, near = Math.hypot(px, pz), found = nearest.get(k2);
    if (!found || near < found.near) nearest.set(k2, { near, s: s.i, o: o.i, next, t, share, turn: Math.sign(dot) });
  }
  const pairs = [...nearest.values()], pull = i => streets.get(flat[i].id).pull;
  for (const p of pairs) { p.a = pull(p.s); p.b = pull(p.o); }
  // (one plane across both, as flat as the two are together)
  for (const { s, o, share, turn } of pairs) { fall[s] += share * m[o] * turn; many[s] += share; }
  for (let i = 0; i < n; i++) if (many[i] && !held[i]) m[i] = (m[i] + fall[i]) / (1 + many[i]) * (1 - Math.min(1, many[i]) * .5);

  // 3. along every street, and straight on through its corners
  const triples = [], crest = i => streets.get(flat[i].id).crest;
  for (const { first, last } of runs) for (let i = first + 1; i < last; i++) triples.push([i - 1, i, i + 1, 1 / gap(i - 1, i), 1 / gap(i, i + 1), crest(i)]);
  const climbs = [];
  for (const { q, first, last } of runs) for (let i = first; i < last; i++) climbs.push([i, i + 1, Math.max(Math.abs(q.was[i - first + 1] - q.was[i - first]), GENTLE * gap(i, i + 1)) + STEEPER * gap(i, i + 1)]);
  const groups = [...corners.values()].filter(l => l.length > 1);
  for (const l of groups) for (const { i, end } of l) for (const { i: k, end: too } of l) {
    if (i >= k || !end || !too || flat[i].id === flat[k].id) continue;
    const a = i === flat[i].first ? i + 1 : i - 1, b = k === flat[k].first ? k + 1 : k - 1;
    if (a > flat[i].last || b > flat[k].last || a < flat[i].first || b < flat[k].first) continue;
    const u = gap(a, i), v = gap(b, k);
    if (((flat[a].x - flat[i].x) * (flat[b].x - flat[k].x) + (flat[a].z - flat[i].z) * (flat[b].z - flat[k].z)) / u / v < -.85) triples.push([a, i, b, 1 / u, 1 / v, Math.min(crest(i), crest(k))]);
  }
  for (let sweep = 0; sweep < SWEEPS; sweep++) {
    if (sweep < SWEEPS - 100) for (let i = 0; i < n; i++) y[i] += (home[i] - y[i]) * HOME * free[i];
    for (const { s, o, next, t, share, a, b } of pairs) {
      const u = free[s] * a, v = free[o] * b, w = free[next] * b, k = share * (y[o] * (1 - t) + y[next] * t - y[s]) / (u + v * (1 - t) ** 2 + w * t * t || 1);
      y[s] += k * u; y[o] -= k * (1 - t) * v; y[next] -= k * t * w;
    }
    for (const [a, b, most] of climbs) {
      const rise = y[b] - y[a], far = Math.abs(rise) - most, both = free[a] + free[b];
      if (far <= 0 || !both) continue;
      const k = Math.sign(rise) * far / both;
      y[a] += k * free[a]; y[b] -= k * free[b];
    }
    for (const [a, i, b, u, v, most] of triples) {
      const turn = (y[b] - y[i]) * v - (y[i] - y[a]) * u, far = Math.abs(turn) - most * (1 / u + 1 / v) / 2;
      if (far <= 0) continue;
      const k = Math.sign(turn) * far / (free[a] * u * u + free[b] * v * v + free[i] * (u + v) ** 2 || 1);
      y[a] -= k * u * free[a]; y[i] += k * (u + v) * free[i]; y[b] -= k * v * free[b];
    }
    // 2.
    for (const l of groups) {
      let v = 0, w = 0;
      for (const { i, rise, end } of l) { const k = free[i] ? 1 : end ? 1e6 : 1e3; v += k * (y[i] - rise); w += k; }
      for (const { i, rise } of l) if (free[i]) y[i] = v / w + rise;
    }
  }
  for (const { q, first } of runs) {
    q.moved = 0;
    q.points.forEach((p, i) => { q.moved = Math.max(q.moved, Math.abs(y[first + i] - p[2]), 5 * Math.abs(m[first + i] - p[3])); p[2] = y[first + i]; p[3] = m[first + i]; });
  }
}

// surface.mjs lays a crest a little rounder than its stations say, so they stand above it by a part of what it loses.
function sharp(ground, p, loss) {
  if (!loss) return ground(p.x, p.z);
  let w = 0, v = 0;
  for (let d = -3; d <= 3; d++) { const g = Math.exp(-d * d / (2 * loss * loss)); w += g; v += g * ground(p.x + p.dx * d, p.z + p.dz * d); }
  return 2 * ground(p.x, p.z) - v / w;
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
  const blur = (a, sigma) => { const G = Array.from({ length: 28 }, (_, d) => Math.exp(-d * d / (2 * sigma * sigma))); return a.map((_, i) => {
    let w = 0, v = 0;
    for (let j = Math.max(0, i - 27); j <= Math.min(n - 1, i + 27); j++) { const g = G[Math.abs(i - j)]; w += g; v += g * a[j]; }
    return v / w;
  }); };
  r.n = n;
  r.c = blur(c, SIGMA); r.m = blur(m, SIGMA);
}
