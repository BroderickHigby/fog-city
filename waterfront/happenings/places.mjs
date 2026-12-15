// Where a happening can be (waterfront/happenings): a street corner the cab can reach, a stretch of one street,
// a short way along real streets, a sight with a street near it, the district a point is in.
// Pure: no DOM, no three.js, no clock, no Math.random (the caller hands in its seeded `rand`), no storage.
//
// The street index is built from the game's road file (ctx.roads) in slices (build(n) a few thousand edges at a
// time), because the whole of it in one go is a few milliseconds and a frame has less to spare. It keeps:
//   - the corners: road nodes on a drivable street with a name (not a freeway or a ramp: nobody stops there),
//     in the largest piece of the street graph (a corner on a piece the cab cannot drive to is never picked);
//   - for each node the drivable edges out of it, the way they may be driven (one-way streets one way only).
// Water is asked of the world only for the corner that is picked (a few calls, not 9,000): `water(x, z)`.

/** Streets a car may drive on (stairs and footpaths are walk-only). */
const WALK = new Set(['stairs', 'path']);
/** Streets a happening is never on: nobody waits for the cab on a freeway or a ramp. */
const FAST = new Set(['freeway', 'ramp']);
/** A stretch (a slow zone, a convoy) keeps to these: wide enough for a parade, never an alley or a service lane. */
const STRETCH = new Set(['residential', 'collector', 'arterial']);

/**
 * A street name a happening can say: not a stand-in from the road file ("Unnamed 42", "Easement") and not a numbered
 * service road ("Fort Mason 8", "Fort Miley 3"). A happening on "Unnamed 42" would read like a bug.
 */
export function sayable(name) {
  return typeof name === 'string' && name.trim().length > 1 && !/^unnamed\b/i.test(name) && !/^easement$/i.test(name.trim()) && !/\s\d+$/.test(name.trim());
}

/**
 * The street index, built in slices. `roads`: { nodes: [{ id, x, z }], edges: [{ id, a, b, kind, oneway, name, points }] }.
 * Returns { build(n) (true once ready), ready(), corners (Int32Array of node indices), info() } and the read-only
 * parts the pickers below use.
 */
export function createStreets(roads) {
  const nodes = roads?.nodes ?? [], edges = roads?.edges ?? [];
  const index = new Map();
  for (let i = 0; i < nodes.length; i++) index.set(nodes[i].id, i);
  const n = nodes.length;
  const xs = new Float64Array(n), zs = new Float64Array(n);
  for (let i = 0; i < n; i++) { xs[i] = nodes[i].x; zs[i] = nodes[i].z; }
  /** The edges out of each node: [{ e (the edge), to (node index), back (driven from b to a), length }]. */
  const out = Array.from({ length: n }, () => []);
  /** Undirected neighbours (for the pieces of the graph) and whether a node is on a named, slow, drivable street. */
  const near = Array.from({ length: n }, () => []);
  const named = new Uint8Array(n);
  let at = 0, ready = false, corners = new Int32Array(0), main = 0, pieces = 0;

  function addEdge(e) {
    if (!e?.points || e.points.length < 2 || WALK.has(e.kind)) return;
    const a = index.get(e.a), b = index.get(e.b);
    if (a === undefined || b === undefined || a === b) return;
    let length = 0;
    for (let i = 1; i < e.points.length; i++) length += Math.hypot(e.points[i][0] - e.points[i - 1][0], e.points[i][1] - e.points[i - 1][1]);
    if (!(length > 0.5)) return;
    out[a].push({ e, to: b, back: false, length });
    if (!e.oneway) out[b].push({ e, to: a, back: true, length });
    near[a].push(b); near[b].push(a);
    // (a corner is on a street people name: never only an alley, a service lane, a freeway or a ramp; and the cab
    // can drive that street on from the corner, so the corner has a name to say: streetAt)
    if (sayable(e.name) && STRETCH.has(e.kind)) { named[a] = 1; if (!e.oneway) named[b] = 1; }
  }
  // (the pieces of the graph, each node's piece number; the largest piece is where the cab drives)
  function findPieces() {
    const piece = new Int32Array(n).fill(-1), size = [];
    const stack = [];
    for (let s = 0; s < n; s++) {
      if (piece[s] >= 0 || !near[s].length) continue;
      const id = size.length;
      let count = 0;
      piece[s] = id; stack.push(s);
      while (stack.length) {
        const v = stack.pop();
        count++;
        for (const w of near[v]) if (piece[w] < 0) { piece[w] = id; stack.push(w); }
      }
      size.push(count);
    }
    let best = 0;
    for (let i = 1; i < size.length; i++) if (size[i] > size[best]) best = i;
    const list = [];
    for (let i = 0; i < n; i++) if (named[i] && piece[i] === best) list.push(i);
    corners = Int32Array.from(list);
    main = size[best] ?? 0; pieces = size.length;
  }

  return {
    xs, zs, out, nodes,
    /** Take the next `count` edges into the index. True once the whole index is ready. */
    build(count = 4000) {
      if (ready) return true;
      const end = Math.min(edges.length, at + Math.max(1, count));
      for (; at < end; at++) addEdge(edges[at]);
      if (at >= edges.length) { findPieces(); ready = true; }
      return ready;
    },
    ready: () => ready,
    corners: () => corners,
    info: () => ({ ready, nodes: n, edges: at, corners: corners.length, main, pieces }),
  };
}

/** The whole index at once (tests, and the game when a happening is asked for before the slices are done). */
export function buildStreets(roads) {
  const s = createStreets(roads);
  s.build(Infinity);
  return s;
}

const RANK = Object.freeze({ arterial: 3, collector: 2, residential: 1 });
/** The name of the street at a node: of the edges out of it, the main street's (an avenue before a side street). */
export function streetAt(streets, i) {
  let best = null, rank = 0;
  for (const o of streets.out[i] ?? []) {
    const r = RANK[o.e.kind] ?? 0;
    if (r > rank && sayable(o.e.name)) { best = o.e.name; rank = r; }
  }
  return best;
}

/**
 * A corner for a happening: `from` 500 to 1,800 m (by default) from `here`, dry, on a named street of the main
 * piece, and not within `apart` m of a point in `avoid` (the last places). `rand()` gives numbers in [0, 1).
 * Returns { x, z, node, street } or null (no dry corner in the ring after a few tries).
 */
export function pickCorner(streets, here, rand, { min = 500, max = 1800, water = null, avoid = [], apart = 250, tries = 16 } = {}) {
  if (!streets?.ready() || !here || !Number.isFinite(here.x) || !Number.isFinite(here.z)) return null;
  const { xs, zs } = streets, all = streets.corners();
  const ring = [];
  const lo = min * min, hi = max * max;
  for (let k = 0; k < all.length; k++) {
    const i = all[k], dx = xs[i] - here.x, dz = zs[i] - here.z, d2 = dx * dx + dz * dz;
    if (d2 >= lo && d2 <= hi) ring.push(i);
  }
  for (let t = 0; t < tries && ring.length; t++) {
    const pick = Math.min(ring.length - 1, Math.floor(rand() * ring.length));
    const i = ring[pick];
    ring[pick] = ring[ring.length - 1]; ring.pop();
    const x = xs[i], z = zs[i];
    if (avoid.some((p) => p && Math.hypot(p.x - x, p.z - z) < apart)) continue;
    let wet = false;
    try { wet = Boolean(water?.(x, z)); } catch { wet = true; }
    if (wet) continue;
    return { x, z, node: i, street: streetAt(streets, i) };
  }
  return null;
}

/** The nearest corner to a point within `reach` m: { node, x, z, d } or null. One pass over the corners. */
export function nearestCorner(streets, x, z, reach = 400) {
  if (!streets?.ready()) return null;
  const { xs, zs } = streets, all = streets.corners();
  let best = -1, bd = reach * reach;
  for (let k = 0; k < all.length; k++) {
    const i = all[k], dx = xs[i] - x, dz = zs[i] - z, d2 = dx * dx + dz * dz;
    if (d2 <= bd) { bd = d2; best = i; }
  }
  return best < 0 ? null : { node: best, x: xs[best], z: zs[best], d: Math.sqrt(bd) };
}

const heading = (p, q) => Math.atan2(q[0] - p[0], -(q[1] - p[1]));
const turn = (a, b) => Math.abs(Math.atan2(Math.sin(b - a), Math.cos(b - a)));

/**
 * A way along real streets from node `start`, driven the legal way (one-way streets one way only), `want` m long
 * or a little more (never more than `most`: the last edge is cut there). `sameName`: keep to one street (a slow zone:
 * "the blocks of Valencia St"); otherwise it may turn at the end of a street, the straightest way on (a convoy).
 * Never the same node twice, never a freeway, ramp or alley. Returns { points: [[x, z], ...], cum, length,
 * streets: [names], end: node } or null when the streets there do not make `least` m.
 */
export function walkStreets(streets, start, rand, { want = 320, most = 450, least = 220, sameName = true } = {}) {
  if (!streets?.ready() || !(start >= 0)) return null;
  const firsts = (streets.out[start] ?? []).filter((o) => STRETCH.has(o.e.kind) && sayable(o.e.name));
  if (!firsts.length) return null;
  const first = firsts[Math.min(firsts.length - 1, Math.floor(rand() * firsts.length))];
  const name = first.e.name;
  const points = [], names = [];
  const seen = new Set([start]);
  let length = 0, step = first, node = start;
  const push = (p) => { const q = points[points.length - 1]; if (!q || Math.hypot(p[0] - q[0], p[1] - q[1]) > 0.05) points.push(p); };
  while (step) {
    const pts = step.back ? step.e.points.slice().reverse() : step.e.points;
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      if (points.length) {
        const q = points[points.length - 1], seg = Math.hypot(p[0] - q[0], p[1] - q[1]);
        if (length + seg > most) {
          const t = (most - length) / (seg || 1);
          push([q[0] + (p[0] - q[0]) * t, q[1] + (p[1] - q[1]) * t]);
          length = most;
          break;
        }
        length += seg;
      }
      push(p);
    }
    if (names[names.length - 1] !== step.e.name) names.push(step.e.name);
    node = step.to;
    seen.add(node);
    if (length >= want || length >= most) break;
    // the next edge: the same street when it goes on, else (a convoy only) the straightest way on
    const inbound = heading(points[Math.max(0, points.length - 2)], points[points.length - 1]);
    let next = null, nextTurn = Infinity;
    for (const o of streets.out[node] ?? []) {
      if (seen.has(o.to) || !STRETCH.has(o.e.kind) || !sayable(o.e.name)) continue;
      const pts2 = o.back ? o.e.points.slice().reverse() : o.e.points;
      const t = turn(inbound, heading(pts2[0], pts2[1]));
      const same = o.e.name === name;
      if (sameName && !same) continue;
      // (the same street first; then the least turn, never a U-turn)
      const cost = (same ? 0 : 10) + t;
      if (t < 2.4 && cost < nextTurn) { next = o; nextTurn = cost; }
    }
    step = next;
  }
  if (length < least || points.length < 2) return null;
  const cum = [0];
  for (let i = 1; i < points.length; i++) cum.push(cum[i - 1] + Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]));
  return { points, cum, length: cum[cum.length - 1], streets: names, end: node };
}

/** The point `s` metres along a way ({ points, cum }). */
export function pointAlong(way, s) {
  const { points, cum } = way;
  if (s <= 0) return { x: points[0][0], z: points[0][1] };
  for (let i = 1; i < points.length; i++) {
    if (cum[i] >= s) {
      const t = (s - cum[i - 1]) / (cum[i] - cum[i - 1] || 1);
      return { x: points[i - 1][0] + (points[i][0] - points[i - 1][0]) * t, z: points[i - 1][1] + (points[i][1] - points[i - 1][1]) * t };
    }
  }
  const p = points[points.length - 1];
  return { x: p[0], z: p[1] };
}

// ---------------------------------------------------------------- districts
const inRing = (x, z, ring) => {
  let c = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, zi] = ring[i], [xj, zj] = ring[j];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c;
  }
  return c;
};
/** The district a point is in (districts.json: { districts: [{ id, name, polygons, bbox }] }): { id, name } or null. */
export function districtAt(districts, x, z) {
  for (const d of districts?.districts ?? []) {
    const b = d.bbox;
    if (Array.isArray(b) && b.length === 4 && (x < b[0] || z < b[1] || x > b[2] || z > b[3])) continue;
    for (const [outer, ...holes] of d.polygons ?? []) {
      if (outer && inRing(x, z, outer) && !holes.some((h) => inRing(x, z, h))) return { id: d.id, name: String(d.name).split('/')[0].trim() };
    }
  }
  return null;
}

// ---------------------------------------------------------------- sights
/**
 * The sights a photo op may name: `list` [{ id, name, x, z, range }] (the photo hunt's sights in local metres), each
 * with the nearest corner within `street` m (a sight in the bay, an island or a bridge span has none and is left out).
 * Returns [{ id, name, x, z, range, corner: { node, x, z, d } }].
 */
export function photoSights(streets, list, { street = 300 } = {}) {
  const out = [];
  for (const s of list ?? []) {
    if (!s || !Number.isFinite(s.x) || !Number.isFinite(s.z)) continue;
    const corner = nearestCorner(streets, s.x, s.z, street);
    if (corner) out.push({ id: s.id, name: s.name, x: s.x, z: s.z, range: s.range, corner });
  }
  return out;
}
