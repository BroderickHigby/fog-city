// The QA ride's route: one tour over every drivable street of the game's road graph,
// district by district, with little repeated driving (a route-inspection tour).
//
// Pure: plain objects in, plain objects out. scripts/qa/waterfront/qa-ride-tour.mjs runs it once
// on the game's own roads (waterfront/world.mjs prepareWorld) and stores waterfront/qa-ride/tour.json.
//
// Method, per district (each edge belongs to the district that holds its midpoint):
//  1. split the district's edges into connected pieces;
//  2. in each piece pair the odd-degree junctions greedily by shortest path (the classic
//     route-inspection fix). A pair joined by a path of DRIVE_REPEAT_MAX_M or less drives that
//     path again ("repeat"); a farther pair becomes a cut ("jump"). The dearest pair is left
//     open, so each piece is one open Euler trail from one of its ends to the other;
//  3. visit the pieces nearest first; a link of LINK_DRIVE_MAX_M or less is driven, a longer one
//     is a jump. Districts follow the same nearest-first rule from the Ferry Building.
// The camera has no traffic, so one-way directions are not kept.

export const TOUR_VERSION = 1;
/** A matched pair of odd junctions this close (by road) is joined by driving the path again. */
export const DRIVE_REPEAT_MAX_M = 300;
/** A link between pieces or districts this short (by road) is driven; a longer one is a cut. */
export const LINK_DRIVE_MAX_M = 600;
/** How far the pairing search looks from each odd junction. */
const PAIR_SEARCH_M = 1500;
/** The district the tour starts in: the Ferry Building's. */
export const START_DISTRICT = 'financial-district-south-beach';

/** Streets the ride covers: open to cars, at street level (no freeways, ramps, paths or stairs). */
export function drivableEdge(e) {
  return Boolean(e && Array.isArray(e.points) && e.points.length >= 2 && e.a && e.b && !e.pedestrian && e.gradeSeparated !== true
    && !['freeway', 'ramp', 'path', 'stairs', 'footway'].includes(e.kind));
}

export function polylineLength(points) {
  let n = 0;
  for (let i = 1; i < points.length; i++) n += Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
  return n;
}

/** The point halfway along a polyline. */
export function midpoint(points) {
  const half = polylineLength(points) / 2;
  let run = 0;
  for (let i = 1; i < points.length; i++) {
    const [ax, az] = points[i - 1], [bx, bz] = points[i];
    const d = Math.hypot(bx - ax, bz - az);
    if (run + d >= half && d > 0) { const t = (half - run) / d; return [ax + (bx - ax) * t, az + (bz - az) * t]; }
    run += d;
  }
  return points[0];
}

function inRing(x, z, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, zi] = ring[i], [xj, zj] = ring[j];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

/** True when (x, z) is inside a district (any of its polygons, outside their holes). */
export function inDistrict(d, x, z) {
  if (d.bbox) { const [w, n, e, s] = d.bbox; if (x < w || x > e || z < n || z > s) return false; }
  return d.polygons.some(([outer, ...holes]) => inRing(x, z, outer) && !holes.some((h) => inRing(x, z, h)));
}

/** The district holding (x, z), or the one whose box is nearest. */
export function districtAt(districts, x, z) {
  for (const d of districts) if (inDistrict(d, x, z)) return d;
  let best = null, bestD = Infinity;
  for (const d of districts) {
    const [w, n, e, s] = d.bbox;
    const dx = Math.max(w - x, 0, x - e), dz = Math.max(n - z, 0, z - s), dd = dx * dx + dz * dz;
    if (dd < bestD) { bestD = dd; best = d; }
  }
  return best;
}

class Heap {
  constructor() { this.k = []; this.v = []; }
  get size() { return this.k.length; }
  push(key, value) {
    const k = this.k, v = this.v; let i = k.length; k.push(key); v.push(value);
    while (i > 0) { const p = (i - 1) >> 1; if (k[p] <= key) break; k[i] = k[p]; v[i] = v[p]; i = p; }
    k[i] = key; v[i] = value;
  }
  pop() {
    const k = this.k, v = this.v, top = v[0], lastK = k.pop(), lastV = v.pop();
    if (k.length) {
      let i = 0; const n = k.length;
      for (;;) { let c = 2 * i + 1; if (c >= n) break; if (c + 1 < n && k[c + 1] < k[c]) c++; if (k[c] >= lastK) break; k[i] = k[c]; v[i] = v[c]; i = c; }
      k[i] = lastK; v[i] = lastV;
    }
    return top;
  }
}

/**
 * Shortest paths from `from` over `adj` (node -> [{edge, to, len}]) up to `cutoff` metres.
 * Returns {dist: Map(node -> m), prev: Map(node -> {edge, from})}.
 */
function dijkstra(adj, from, cutoff, allowed = null) {
  const dist = new Map([[from, 0]]), prev = new Map(), heap = new Heap();
  heap.push(0, from);
  while (heap.size) {
    const u = heap.pop(), du = dist.get(u);
    if (du > cutoff) break;
    for (const link of adj.get(u) ?? []) {
      if (allowed && !allowed.has(link.edge)) continue;
      const dv = du + link.len;
      if (dv < (dist.get(link.to) ?? Infinity)) { dist.set(link.to, dv); prev.set(link.to, { edge: link.edge, from: u }); heap.push(dv, link.to); }
    }
  }
  return { dist, prev };
}

function pathTo(prev, from, to) {
  const out = [];
  for (let n = to; n !== from; ) { const p = prev.get(n); if (!p) return null; out.push({ edge: p.edge, from: p.from, to: n }); n = p.from; }
  return out.reverse();
}

/**
 * Plan the tour. roads: {nodes:[{id,x,z}], edges:[{id,a,b,points,...}]}; districts: [{id,name,polygons,bbox}].
 * Returns {version, districts:[{id, name, steps}], stats}. A step is one of
 *   {edge: id, forward: bool, repeat: bool}  (drive an edge; repeat = driven before or a deadhead)
 *   {jump: nodeId}                            (cut to a junction).
 */
export function planTour(roads, districts, options = {}) {
  const driveRepeat = options.driveRepeatMax ?? DRIVE_REPEAT_MAX_M, linkDrive = options.linkDriveMax ?? LINK_DRIVE_MAX_M;
  const nodes = new Map(roads.nodes.map((n) => [n.id, n]));
  const edges = roads.edges.filter((e) => drivableEdge(e) && nodes.has(e.a) && nodes.has(e.b));
  const len = new Map(edges.map((e) => [e.id, Math.max(0.01, polylineLength(e.points))]));
  const byId = new Map(edges.map((e) => [e.id, e]));
  const adj = new Map();
  const link = (u, v, e) => { if (!adj.has(u)) adj.set(u, []); adj.get(u).push({ edge: e.id, to: v, len: len.get(e.id) }); };
  for (const e of edges) { link(e.a, e.b, e); if (e.a !== e.b) link(e.b, e.a, e); }
  const xz = (id) => { const n = nodes.get(id); return [n.x, n.z]; };
  const dist2 = (a, b) => { const [ax, az] = xz(a), [bx, bz] = xz(b); return (ax - bx) ** 2 + (az - bz) ** 2; };

  // 1. edges by district
  const groups = new Map(districts.map((d) => [d.id, []]));
  for (const e of edges) { const [x, z] = midpoint(e.points); const d = districtAt(districts, x, z); if (d) groups.get(d.id).push(e); }

  // 2. pieces and their pairings
  function planPieces(list) {
    const mine = new Set(list.map((e) => e.id));
    const seen = new Set(), pieces = [];
    for (const e of list) {
      if (seen.has(e.id)) continue;
      const piece = [], stack = [e.a], nodesIn = new Set([e.a]);
      while (stack.length) {
        const u = stack.pop();
        for (const l of adj.get(u) ?? []) {
          if (!mine.has(l.edge)) continue;
          if (!seen.has(l.edge)) { seen.add(l.edge); piece.push(byId.get(l.edge)); }
          if (!nodesIn.has(l.to)) { nodesIn.add(l.to); stack.push(l.to); }
        }
      }
      pieces.push({ edges: piece, nodes: nodesIn, ids: new Set(piece.map((p) => p.id)) });
    }
    for (const p of pieces) {
      const degree = new Map();
      for (const e of p.edges) { degree.set(e.a, (degree.get(e.a) ?? 0) + 1); degree.set(e.b, (degree.get(e.b) ?? 0) + 1); }
      const odd = [...degree].filter(([, d]) => d % 2).map(([n]) => n);
      const oddSet = new Set(odd), candidates = [], paths = new Map();
      for (const u of odd) {
        const { dist, prev } = dijkstra(adj, u, PAIR_SEARCH_M, p.ids);
        for (const v of odd) {
          if (v <= u || !dist.has(v)) continue;
          candidates.push([dist.get(v), u, v]);
          paths.set(u + '|' + v, () => pathTo(prev, u, v));
        }
      }
      candidates.sort((a, b) => a[0] - b[0]);
      const matched = new Set(), pairs = [];
      for (const [d, u, v] of candidates) {
        if (matched.has(u) || matched.has(v)) continue;
        matched.add(u); matched.add(v);
        pairs.push({ u, v, cost: d, path: paths.get(u + '|' + v) });
      }
      // Odd junctions beyond the search: pair them by straight line, as cuts.
      const rest = odd.filter((n) => !matched.has(n) && oddSet.has(n));
      while (rest.length > 1) {
        const u = rest.shift();
        let bi = 0; for (let i = 1; i < rest.length; i++) if (dist2(u, rest[i]) < dist2(u, rest[bi])) bi = i;
        const v = rest.splice(bi, 1)[0];
        pairs.push({ u, v, cost: Infinity, path: null });
      }
      // The dearest pair stays open: the piece becomes one trail between its two ends.
      let open = null;
      if (pairs.length) { let bi = 0; for (let i = 1; i < pairs.length; i++) if (pairs[i].cost > pairs[bi].cost) bi = i; open = pairs.splice(bi, 1)[0]; }
      p.ends = open ? [open.u, open.v] : null;
      p.extra = [];
      for (const pair of pairs) {
        const route = pair.cost <= driveRepeat ? pair.path?.() : null;
        if (route) for (const step of route) p.extra.push({ edge: step.edge, a: step.from, b: step.to, repeat: true });
        else p.extra.push({ jump: true, a: pair.u, b: pair.v });
      }
    }
    return pieces;
  }

  // Hierholzer: one trail over the piece's edges, its repeats and its cuts.
  function trail(piece, start) {
    const slots = [];
    for (const e of piece.edges) slots.push({ edge: e.id, a: e.a, b: e.b, repeat: false });
    slots.push(...piece.extra);
    const at = new Map();
    slots.forEach((s, i) => { for (const n of s.a === s.b ? [s.a] : [s.a, s.b]) { if (!at.has(n)) at.set(n, []); at.get(n).push(i); } });
    const used = new Uint8Array(slots.length), ptr = new Map(), stack = [{ node: start, via: -1, from: null }], out = [];
    while (stack.length) {
      const top = stack[stack.length - 1], list = at.get(top.node) ?? [];
      let p = ptr.get(top.node) ?? 0;
      while (p < list.length && used[list[p]]) p++;
      ptr.set(top.node, p);
      if (p < list.length) {
        const i = list[p]; used[i] = 1;
        const s = slots[i], next = s.a === top.node ? s.b : s.a;
        stack.push({ node: next, via: i, from: top.node });
      } else {
        stack.pop();
        if (top.via >= 0) out.push({ slot: slots[top.via], from: top.from, to: top.node });
      }
    }
    out.reverse();
    return out;
  }

  const covered = new Set();
  const asStep = ({ slot, from, to }) => {
    if (slot.jump) return { jump: to };
    const e = byId.get(slot.edge);
    const forward = e.a === e.b ? true : from === e.a;
    const repeat = covered.has(e.id);
    covered.add(e.id);
    return { edge: e.id, forward, repeat };
  };
  const linkSteps = (from, to) => {
    if (from === to) return [];
    const { dist, prev } = dijkstra(adj, from, linkDrive);
    if (!dist.has(to)) return [{ jump: to }];
    return pathTo(prev, from, to).map((s) => asStep({ slot: { edge: s.edge }, from: s.from, to: s.to }));
  };
  const startsOf = (piece) => (piece.ends ? piece.ends : [...piece.nodes]);

  // 3. districts nearest first from the Ferry Building, pieces nearest first inside each
  const planned = new Map(districts.map((d) => [d.id, planPieces(groups.get(d.id))]));
  const out = [];
  let here = null;
  const remaining = new Set(districts.filter((d) => groups.get(d.id).length).map((d) => d.id));
  const nearestStart = (pieces) => {
    let best = null, bestD = Infinity;
    for (const p of pieces) for (const n of startsOf(p)) { const d = here ? dist2(here, n) : 0; if (d < bestD) { bestD = d; best = { piece: p, node: n }; } }
    return { best, d: bestD };
  };
  while (remaining.size) {
    let id;
    if (!here) id = remaining.has(START_DISTRICT) ? START_DISTRICT : [...remaining][0];
    else { let bestD = Infinity; for (const r of remaining) { const { d } = nearestStart(planned.get(r)); if (d < bestD) { bestD = d; id = r; } } }
    remaining.delete(id);
    const d = districts.find((x) => x.id === id), pieces = [...planned.get(id)], steps = [];
    if (!here) { // the first district starts at the piece end nearest the Ferry Building clock tower
      let best = null, bd = Infinity;
      for (const p of pieces) for (const n of startsOf(p)) { const [x, z] = xz(n); const dd = x * x + z * z; if (dd < bd) { bd = dd; best = n; } }
      here = best;
    }
    while (pieces.length) {
      const { best } = nearestStart(pieces);
      pieces.splice(pieces.indexOf(best.piece), 1);
      let start = best.node;
      if (best.piece.ends) { const [u, v] = best.piece.ends; start = dist2(here, u) <= dist2(here, v) ? u : v; }
      steps.push(...linkSteps(here, start));
      const t = trail(best.piece, start);
      steps.push(...t.map(asStep));
      here = t.length ? t[t.length - 1].to : start;
    }
    out.push({ id: d.id, name: d.name, steps });
  }
  return { version: TOUR_VERSION, districts: out, stats: tourStats(out, byId, len, edges) };
}

/** Lengths and shares of a planned tour: street (first pass), repeat, cuts, and coverage. */
export function tourStats(districts, byId, len, edges) {
  let street = 0, repeat = 0, jumps = 0, streets = 0;
  const seen = new Set();
  const per = districts.map((d) => {
    let s = 0, r = 0, j = 0, n = 0;
    for (const st of d.steps) {
      if (st.jump) { j++; continue; }
      const l = len.get(st.edge) ?? 0;
      if (st.repeat) r += l; else { s += l; n++; seen.add(st.edge); }
    }
    street += s; repeat += r; jumps += j; streets += n;
    return { id: d.id, streetM: Math.round(s), repeatM: Math.round(r), jumps: j, streets: n };
  });
  const missing = edges.filter((e) => !seen.has(e.id)).map((e) => e.id);
  return { streets, streetM: Math.round(street), repeatM: Math.round(repeat), repeatShare: +(repeat / Math.max(1, street + repeat)).toFixed(4), jumps, missing, districts: per };
}

/** Compact form for tour.json: "id" forward, "-id" reverse, "+id" forward repeat, "~id" reverse repeat, ">node" cut. */
export function encodeSteps(steps) {
  return steps.map((s) => (s.jump ? '>' + s.jump : (s.repeat ? (s.forward ? '+' : '~') : s.forward ? '' : '-') + s.edge));
}

export function decodeStep(code) {
  const c = code[0];
  if (c === '>') return { jump: code.slice(1) };
  if (c === '-') return { edge: code.slice(1), forward: false, repeat: false };
  if (c === '+') return { edge: code.slice(1), forward: true, repeat: true };
  if (c === '~') return { edge: code.slice(1), forward: false, repeat: true };
  return { edge: code, forward: true, repeat: false };
}
