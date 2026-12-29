// The Powell–Hyde cable car line on the game's road graph (pure: no three.js, no DOM).
//
// Real route (Wikipedia, "San Francisco cable car system", Powell–Hyde line, checked 2026-11-28):
//   outbound: Powell & Market turntable, north on Powell St, west on Jackson St, north on
//             Hyde St over Russian Hill (past the top of the crooked block of Lombard St) and
//             down to the Hyde & Beach turntable in Victorian Park.
//   inbound:  south on Hyde St, east on Washington St, south on Powell St to Market.
// Jackson and Washington are one-way for the line, so each carries a single track. Powell and
// Hyde carry two. Line length 2.1 mi (3.4 km); cable speed 9.5 mph (4.25 m/s).
//
// The game's road graph ends Powell St at the Eddy St node, 29 m short of Market St's centre
// line. The Powell turntable stands 10 m south of that node, at the foot of Powell.
//
// buildCableRoute(roads, ground, site) returns one closed cycle: the outbound path (Powell
// table to Hyde table) followed by the inbound path (Hyde table to Powell table). s is the
// distance along the cycle; the two tables sit at s = 0 (= length) and s = outbound.
// Every point is sampled each metre with its height, so a car's body follows the grade.

export const GAUGE = 1.067; // 3 ft 6 in
export const TRACK_OFFSET = 1.75; // track centre from the street centre line on two-track streets
export const CABLE_SPEED = 4.25; // 9.5 mph
export const NODES = Object.freeze({
  powellEddy: 'n50350000',
  powellJackson: 'n25049000',
  powellWashington: 'n25048000',
  hydeJackson: 'n25276000',
  hydeWashington: 'n25261000',
  hydeBeach: 'n30766000',
});
/** Named stops (longer dwell) by the cross street of the node the car stops before. */
export const NAMED_STOPS = Object.freeze({
  'Powell St': ["O'Farrell St", 'Geary St', 'Post St', 'Sutter St', 'California St', 'Clay St'],
  'Hyde St': ['Pacific Ave', 'Broadway', 'Vallejo St', 'Green St', 'Union St', 'Filbert St', 'Greenwich St', 'Lombard St', 'Chestnut St', 'North Point St', 'Washington St', 'Jackson St'],
  'Jackson St': ['Mason St', 'Taylor St', 'Jones St', 'Leavenworth St'],
  'Washington St': ['Leavenworth St', 'Jones St', 'Taylor St', 'Mason St'],
});

const hyp = Math.hypot;
function unit(dx, dz) { const l = hyp(dx, dz) || 1; return [dx / l, dz / l]; }

/** The chain of edges of one street from node a to node b (breadth-first over that street). */
export function streetChain(roads, name, from, to) {
  const edges = roads.edges.filter((e) => e.name === name);
  const at = new Map();
  for (const e of edges) for (const n of [e.a, e.b]) { if (!at.has(n)) at.set(n, []); at.get(n).push(e); }
  const prev = new Map([[from, null]]), queue = [from];
  while (queue.length) {
    const n = queue.shift();
    if (n === to) break;
    for (const e of at.get(n) ?? []) {
      const m = e.a === n ? e.b : e.a;
      if (!prev.has(m)) { prev.set(m, { e, n }); queue.push(m); }
    }
  }
  if (!prev.has(to)) throw new Error(`no ${name} chain from ${from} to ${to}`);
  const steps = [];
  for (let n = to; prev.get(n); n = prev.get(n).n) steps.unshift({ edge: prev.get(n).e, from: prev.get(n).n, to: n });
  const points = [], nodes = [];
  for (const { edge, from: a } of steps) {
    const pts = edge.a === a ? edge.points : [...edge.points].reverse();
    if (!points.length) { points.push(pts[0]); nodes.push({ node: a, i: 0 }); }
    for (let i = 1; i < pts.length; i++) points.push(pts[i]);
    nodes.push({ node: edge.a === a ? edge.b : edge.a, i: points.length - 1, edge: edge.id });
  }
  return { points, nodes, steps };
}

/** Offset a polyline to the right of travel by d (miter at the vertices). */
export function offsetLine(points, d) {
  if (!d) return points.map((p) => [p[0], p[1]]);
  return points.map((p, i) => {
    const a = points[Math.max(0, i - 1)], b = points[Math.min(points.length - 1, i + 1)];
    const [tx, tz] = unit(b[0] - a[0], b[1] - a[1]);
    // Right of travel in this frame (+x east, +z south): (-tz, tx).
    return [p[0] - tz * d, p[1] + tx * d];
  });
}

function lineMeet(a0, a1, b0, b1) {
  const r = [a1[0] - a0[0], a1[1] - a0[1]], s = [b1[0] - b0[0], b1[1] - b0[1]];
  const den = r[0] * s[1] - r[1] * s[0];
  if (Math.abs(den) < 1e-6) return [(a1[0] + b0[0]) / 2, (a1[1] + b0[1]) / 2];
  const t = ((b0[0] - a0[0]) * s[1] - (b0[1] - a0[1]) * s[0]) / den;
  return [a0[0] + r[0] * t, a0[1] + r[1] * t];
}

/** Join polylines end to start; perpendicular joins meet where their lines cross. */
export function joinLegs(legs) {
  const out = [];
  for (const leg of legs) {
    const pts = leg.map((p) => [p[0], p[1]]);
    if (out.length > 1 && pts.length > 1) {
      const a0 = out[out.length - 2], a1 = out[out.length - 1], b0 = pts[0], b1 = pts[1];
      const [ax, az] = unit(a1[0] - a0[0], a1[1] - a0[1]), [bx, bz] = unit(b1[0] - b0[0], b1[1] - b0[1]);
      if (Math.abs(ax * bz - az * bx) > 0.35) {
        out[out.length - 1] = lineMeet(a0, a1, b0, b1);
        pts.shift();
      } else if (hyp(a1[0] - b0[0], a1[1] - b0[1]) < 0.3) pts.shift();
    }
    out.push(...pts);
  }
  return out;
}

/** Round every vertex with a circular arc: radius `corner` at turns over 35°, else `bend`. */
export function filletLine(points, corner = 10, bend = 60) {
  const out = [points[0]];
  for (let i = 1; i < points.length - 1; i++) {
    const p = points[i], a = points[i - 1], b = points[i + 1];
    const [ux, uz] = unit(p[0] - a[0], p[1] - a[1]), [vx, vz] = unit(b[0] - p[0], b[1] - p[1]);
    const turn = Math.atan2(ux * vz - uz * vx, ux * vx + uz * vz);
    if (Math.abs(turn) < 0.01) { out.push(p); continue; }
    const la = hyp(p[0] - a[0], p[1] - a[1]), lb = hyp(b[0] - p[0], b[1] - p[1]);
    let r = Math.abs(turn) > 0.6 ? corner : bend;
    let t = r * Math.tan(Math.abs(turn) / 2);
    const lim = Math.min(la, lb) * 0.48;
    if (t > lim) { t = lim; r = t / Math.tan(Math.abs(turn) / 2); }
    const n = Math.max(2, Math.ceil(Math.abs(turn) * r / 1.2));
    const p0 = [p[0] - ux * t, p[1] - uz * t], p1 = [p[0] + vx * t, p[1] + vz * t];
    // Centre: on the normal of the incoming line, on the side the outgoing line turns to.
    let nx = -uz, nz = ux;
    if (nx * vx + nz * vz < 0) { nx = -nx; nz = -nz; }
    const cx = p0[0] + nx * r, cz = p0[1] + nz * r;
    const a0 = Math.atan2(p0[1] - cz, p0[0] - cx), a1 = Math.atan2(p1[1] - cz, p1[0] - cx);
    const sweep = Math.atan2(Math.sin(a1 - a0), Math.cos(a1 - a0));
    for (let k = 0; k <= n; k++) {
      const ang = a0 + sweep * (k / n);
      out.push([cx + Math.cos(ang) * r, cz + Math.sin(ang) * r]);
    }
  }
  out.push(points[points.length - 1]);
  return out;
}

/** Resample a polyline every `step` metres: { xs, zs, s, length }. */
export function resample(points, step = 1) {
  const cum = [0];
  for (let i = 1; i < points.length; i++) cum.push(cum[i - 1] + hyp(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]));
  const length = cum[cum.length - 1], n = Math.max(1, Math.round(length / step));
  const xs = new Float64Array(n + 1), zs = new Float64Array(n + 1);
  let j = 0;
  for (let k = 0; k <= n; k++) {
    const s = (length * k) / n;
    while (j < cum.length - 2 && cum[j + 1] < s) j++;
    const seg = cum[j + 1] - cum[j] || 1, t = Math.min(1, Math.max(0, (s - cum[j]) / seg));
    xs[k] = points[j][0] + (points[j + 1][0] - points[j][0]) * t;
    zs[k] = points[j][1] + (points[j + 1][1] - points[j][1]) * t;
  }
  return { xs, zs, length, step: length / n };
}

function nearestIndex(path, x, z, from = 0, to = path.xs.length) {
  let best = from, d = Infinity;
  for (let i = from; i < to; i++) { const e = (path.xs[i] - x) ** 2 + (path.zs[i] - z) ** 2; if (e < d) { d = e; best = i; } }
  return { i: best, d: Math.sqrt(d) };
}

/** The default Hyde & Beach terminal tracks from waterfront/hyde-pier/turnaround-site.mjs. */
export function hydeTerminal(site) {
  return { table: site.turntable, arrive: [...site.tracks[1]].reverse(), depart: site.tracks[0] };
}

/**
 * The whole line. roads: roads.json; ground(x,z): road height; site: { turntable, tracks }
 * of the Hyde & Beach turnaround (waterfront/hyde-pier/turnaround-site.mjs).
 */
export function buildCableRoute(roads, ground, site) {
  const N = NODES, node = new Map(roads.nodes.map((n) => [n.id, n]));
  const degree = new Map();
  for (const e of roads.edges) for (const n of [e.a, e.b]) degree.set(n, (degree.get(n) ?? 0) + 1);
  const crossName = (id, street) => {
    for (const e of roads.edges) if ((e.a === id || e.b === id) && e.name !== street) return e.name;
    return null;
  };
  const chain = (name, a, b) => streetChain(roads, name, a, b);
  const powellUp = chain('Powell St', N.powellEddy, N.powellJackson);
  const jacksonW = chain('Jackson St', N.powellJackson, N.hydeJackson);
  const hydeDown = chain('Hyde St', N.hydeJackson, N.hydeBeach);
  const hydeUp = chain('Hyde St', N.hydeBeach, N.hydeWashington);
  const washE = chain('Washington St', N.hydeWashington, N.powellWashington);
  const powellDown = chain('Powell St', N.powellWashington, N.powellEddy);

  // Powell & Market: the table 10 m south of the Eddy node, on Powell's line.
  const e0 = powellUp.points[0], e1 = powellUp.points[1];
  const [px, pz] = unit(e0[0] - e1[0], e0[1] - e1[1]);
  const powellTable = [e0[0] + px * 10, e0[1] + pz * 10];
  const powellStub = [e0[0] + px * 3, e0[1] + pz * 3];
  // Hyde & Beach: the traced terminal tracks; Hyde's double track ends 24 m south of Beach.
  const term = hydeTerminal(site);
  const trimFromEnd = (pts, metres) => {
    const out = [...pts];
    let left = metres;
    while (out.length > 1 && left > 0) {
      const a = out[out.length - 2], b = out[out.length - 1], l = hyp(b[0] - a[0], b[1] - a[1]);
      if (l > left) { const t = (l - left) / l; out[out.length - 1] = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]; break; }
      out.pop(); left -= l;
    }
    return out;
  };
  const trimFromStart = (pts, metres) => trimFromEnd([...pts].reverse(), metres).reverse();

  const outbound = filletLine(joinLegs([
    [powellTable, powellStub],
    trimFromStart(offsetLine(powellUp.points, TRACK_OFFSET), 0),
    offsetLine(jacksonW.points, 0),
    trimFromEnd(offsetLine(hydeDown.points, TRACK_OFFSET), 30),
    term.arrive,
    [term.table],
  ]), 10, 60);
  const inbound = filletLine(joinLegs([
    term.depart,
    trimFromStart(offsetLine(hydeUp.points, TRACK_OFFSET), 30),
    offsetLine(washE.points, 0),
    offsetLine(powellDown.points, TRACK_OFFSET),
    [powellStub, powellTable],
  ]), 10, 60);
  const out = resample(outbound, 1), back = resample(inbound, 1);
  const total = out.xs.length + back.xs.length - 1;
  const xs = new Float64Array(total), zs = new Float64Array(total), ys = new Float64Array(total);
  xs.set(out.xs); zs.set(out.zs);
  xs.set(back.xs.subarray(1), out.xs.length); zs.set(back.zs.subarray(1), out.xs.length);
  const outLength = out.length, length = out.length + back.length;
  const sAt = new Float64Array(total);
  for (let i = 0; i < out.xs.length; i++) sAt[i] = i * out.step;
  for (let i = 1; i < back.xs.length; i++) sAt[out.xs.length - 1 + i] = outLength + i * back.step;
  // Heights: the road under the slot, averaged over 5 m so the rails ride over small facets.
  const raw = Array.from(xs, (x, i) => ground(x, zs[i]));
  for (let i = 0; i < total; i++) {
    let sum = 0, n = 0;
    for (let k = -2; k <= 2; k++) { const j = i + k; if (j < 0 || j >= total) continue; sum += raw[j]; n++; }
    ys[i] = sum / n;
  }
  const path = { xs, zs, ys, s: sAt, length, outbound: outLength, count: total };

  // Corners and crossings: every road graph intersection the line passes through.
  const crossings = [], stops = [], signals = [];
  const legs = [
    ['Powell St', powellUp, 0, out.xs.length], ['Jackson St', jacksonW, 0, out.xs.length], ['Hyde St', hydeDown, 0, out.xs.length],
    ['Hyde St', hydeUp, out.xs.length - 1, total], ['Washington St', washE, out.xs.length - 1, total], ['Powell St', powellDown, out.xs.length - 1, total],
  ];
  for (const [street, c, from, to] of legs) {
    c.nodes.forEach((n, k) => {
      const p = node.get(n.node);
      if (!p || (degree.get(n.node) ?? 0) < 3) return;
      const hit = nearestIndex(path, p.x, p.z, from, to);
      if (hit.d > 12) return;
      const s = sAt[hit.i], cross = crossName(n.node, street);
      if (crossings.some((c2) => Math.abs(c2.s - s) < 4)) return;
      crossings.push({ s, node: n.node, street, cross, x: p.x, z: p.z });
      // The approach edge into this node, for its signal.
      const approach = k > 0 ? c.nodes[k].edge : null;
      const stopAt = s - 11.5;
      const head = from === 0 ? 0 : outLength;
      // Cars stop at the near side of every street corner; alleys and places only clatter.
      if (stopAt > head + 20 && approach && /( St| Ave|Broadway)$/.test(cross ?? '')) {
        const named = (NAMED_STOPS[street] ?? []).includes(cross);
        stops.push({ s: stopAt, node: n.node, edge: approach, street, cross, dwell: named ? 9 : 3.5, named });
        signals.push({ s: stopAt, node: n.node, edge: approach });
      }
    });
  }
  // The Powell & Jackson and Hyde & Washington corners: the turning car passes the node too.
  crossings.sort((a, b) => a.s - b.s);
  stops.sort((a, b) => a.s - b.s);
  signals.sort((a, b) => a.s - b.s);
  const tables = [
    { id: 'powell', name: 'Powell & Market', s: 0, x: powellTable[0], z: powellTable[1], y: ground(...powellTable) },
    { id: 'hyde', name: 'Hyde & Beach', s: outLength, x: term.table[0], z: term.table[1], y: ground(...term.table) },
  ];
  return { path, crossings, stops, signals, tables, length, outbound: outLength, legs: legs.map(([street, c]) => ({ street, from: c.nodes[0].node, to: c.nodes.at(-1).node, length: c.points.length })) };
}

/** Index and fraction of cycle distance s (wrapped). */
function locate(path, s) {
  const L = path.length;
  s = ((s % L) + L) % L;
  let lo = 0, hi = path.count - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (path.s[m] <= s) lo = m; else hi = m; }
  const seg = path.s[hi] - path.s[lo] || 1;
  return { i: lo, j: hi, t: Math.min(1, Math.max(0, (s - path.s[lo]) / seg)), s };
}
/** World point at cycle distance s: { x, y, z }. */
export function pointAt(route, s) {
  const p = route.path, { i, j, t } = locate(p, s);
  return { x: p.xs[i] + (p.xs[j] - p.xs[i]) * t, y: p.ys[i] + (p.ys[j] - p.ys[i]) * t, z: p.zs[i] + (p.zs[j] - p.zs[i]) * t };
}
/**
 * A car's pose at s: centre on the slot, heading from its two trucks (2.2 m either side),
 * pitch from the rail heights under the trucks. The trucks never straddle a table cusp.
 */
export function poseAt(route, s, half = 2.2) {
  const L = route.length, out = route.outbound;
  let s0 = s - half, s1 = s + half;
  // Keep both trucks on the same leg next to a table.
  const legStart = s < out ? 0 : out, legEnd = s < out ? out : L;
  if (s0 < legStart) { s0 = legStart; s1 = legStart + 2 * half; }
  if (s1 > legEnd) { s1 = legEnd; s0 = legEnd - 2 * half; }
  const a = pointAt(route, s0), b = pointAt(route, s1), c = pointAt(route, s);
  const dx = b.x - a.x, dz = b.z - a.z, l = hyp(dx, dz) || 1;
  const heading = Math.atan2(dx, -dz);
  return { x: c.x, y: (a.y + b.y) / 2, z: c.z, heading, pitch: Math.atan2(b.y - a.y, l), tx: dx / l, tz: dz / l };
}
/** Nearest cycle distance to (x, z), searched over the whole path (coarse, then fine). */
export function nearestS(route, x, z) {
  const p = route.path;
  let best = 0, d = Infinity;
  for (let i = 0; i < p.count; i += 8) { const e = (p.xs[i] - x) ** 2 + (p.zs[i] - z) ** 2; if (e < d) { d = e; best = i; } }
  const hit = nearestIndex(p, x, z, Math.max(0, best - 9), Math.min(p.count, best + 10));
  return { s: p.s[hit.i], d: hit.d };
}
