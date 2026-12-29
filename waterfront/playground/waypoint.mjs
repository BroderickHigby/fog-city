// The map's waypoint (owner, 2026-12-03: "you should be able to click to make your car go exactly where you
// need to or where things are"): the shortest way along the streets from the car to a point picked on the
// map. Pure: no DOM, no three.js. The streets are the game's road file (nodes, edges with `a`, `b`, `points`,
// `oneway`, `kind`); stairs and footpaths are left out, one-way streets are driven the right way.
const WALK = new Set(['stairs', 'path']);
const CELL = 120;
/** Against a one-way street: allowed only for the last or the first few metres, at a price, so a point picked on
 * a one-way block always has a way to it. */
const WRONG_WAY = 6;

class Heap {
  constructor() { this.k = []; this.v = []; }
  get size() { return this.k.length; }
  push(key, value) {
    const k = this.k, v = this.v;
    let i = k.length; k.push(key); v.push(value);
    while (i > 0) { const p = (i - 1) >> 1; if (k[p] <= key) break; k[i] = k[p]; v[i] = v[p]; i = p; }
    k[i] = key; v[i] = value;
  }
  pop() {
    const k = this.k, v = this.v, top = v[0], key = k.pop(), value = v.pop(), n = k.length;
    if (n) {
      let i = 0;
      for (;;) { let c = 2 * i + 1; if (c >= n) break; if (c + 1 < n && k[c + 1] < k[c]) c++; if (k[c] >= key) break; k[i] = k[c]; v[i] = v[c]; i = c; }
      k[i] = key; v[i] = value;
    }
    return top;
  }
}

/** The road file made ready for routing: a street index for snapping and the directed steps out of each node. */
export function createNavigator(roads) {
  const nodes = new Map(roads.nodes.map((n) => [n.id, n]));
  const edges = [], out = new Map(), cells = new Map();
  for (const e of roads.edges) {
    if (!e.points || e.points.length < 2 || WALK.has(e.kind) || !nodes.has(e.a) || !nodes.has(e.b)) continue;
    const cum = [0];
    for (let i = 1; i < e.points.length; i++) cum.push(cum[i - 1] + Math.hypot(e.points[i][0] - e.points[i - 1][0], e.points[i][1] - e.points[i - 1][1]));
    const length = cum[cum.length - 1];
    if (!(length > 0.5)) continue;
    const edge = { id: e.id, a: e.a, b: e.b, name: e.name ?? '', oneway: Boolean(e.oneway), points: e.points, cum, length };
    edges.push(edge);
    const add = (from, to, reverse) => { let l = out.get(from); if (!l) out.set(from, l = []); l.push({ edge, to, reverse }); };
    add(e.a, e.b, false);
    if (!e.oneway) add(e.b, e.a, true);
    for (let i = 1; i < e.points.length; i++) {
      const [x0, z0] = e.points[i - 1], [x1, z1] = e.points[i];
      for (let cx = Math.floor(Math.min(x0, x1) / CELL); cx <= Math.floor(Math.max(x0, x1) / CELL); cx++)
        for (let cz = Math.floor(Math.min(z0, z1) / CELL); cz <= Math.floor(Math.max(z0, z1) / CELL); cz++) {
          const key = cx + ',' + cz; let l = cells.get(key); if (!l) cells.set(key, l = []);
          l.push(edge, i);
        }
    }
  }

  /** The nearest point on a street within `reach` m: { edge, s (metres from the edge's `a`), x, z, d } or null. */
  function snap(x, z, reach = 400) {
    let best = null;
    const c0x = Math.floor(x / CELL), c0z = Math.floor(z / CELL), rings = Math.ceil(reach / CELL);
    for (let ring = 0; ring <= rings; ring++) {
      // (once a hit is nearer than the ring just searched can still beat, stop)
      if (best && best.d <= (ring - 1) * CELL) break;
      for (let cx = c0x - ring; cx <= c0x + ring; cx++) for (let cz = c0z - ring; cz <= c0z + ring; cz++) {
        if (Math.max(Math.abs(cx - c0x), Math.abs(cz - c0z)) !== ring) continue;
        const l = cells.get(cx + ',' + cz);
        if (!l) continue;
        for (let k = 0; k < l.length; k += 2) {
          const edge = l[k], i = l[k + 1], [ax, az] = edge.points[i - 1], [bx, bz] = edge.points[i];
          const dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
          const px = ax + t * dx, pz = az + t * dz, d = Math.hypot(px - x, pz - z);
          if (d <= reach && (!best || d < best.d)) best = { edge, s: edge.cum[i - 1] + t * (edge.cum[i] - edge.cum[i - 1]), x: px, z: pz, d };
        }
      }
    }
    return best;
  }

  /** The edge's points from metre s0 to metre s1 (s0 > s1: backwards). */
  function slice(edge, s0, s1) {
    const back = s0 > s1, lo = Math.min(s0, s1), hi = Math.max(s0, s1), pts = [], { points, cum } = edge;
    const at = (s) => {
      let i = 1; while (i < cum.length - 1 && cum[i] < s) i++;
      const t = (s - cum[i - 1]) / (cum[i] - cum[i - 1] || 1);
      return [points[i - 1][0] + (points[i][0] - points[i - 1][0]) * t, points[i - 1][1] + (points[i][1] - points[i - 1][1]) * t];
    };
    pts.push(at(lo));
    for (let i = 0; i < points.length; i++) if (cum[i] > lo + 0.01 && cum[i] < hi - 0.01) pts.push(points[i]);
    pts.push(at(hi));
    return back ? pts.reverse() : pts;
  }

  /**
   * The way from `from` {x, z} to `to` {x, z}: { points: [[x, z], ...], length, cum, streets: [names], legs, end: {x, z},
   * street } or null when no street is near either point or they are not joined. `legs` [{ name, s }]: where along the way
   * (metres) each named street begins, the first at 0; an unnamed stretch goes on the street before it (directions.mjs).
   */
  function route(from, to) {
    const A = snap(from.x, from.z, 600), B = snap(to.x, to.z, 600);
    if (!A || !B) return null;
    let points = null;
    const done = (pts, names, marks) => {
      // (the metres at which each street begins, counted on the raw points: the points dropped below add nothing)
      const raw = [0];
      for (let i = 1; i < pts.length; i++) raw.push(raw[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
      const legs = marks.map((m) => ({ name: m.name, s: raw[Math.min(m.i, raw.length - 1)] }));
      const clean = [pts[0]];
      for (const p of pts) { const q = clean[clean.length - 1]; if (Math.hypot(p[0] - q[0], p[1] - q[1]) > 0.05) clean.push(p); }
      if (clean.length < 2) clean.push([clean[0][0], clean[0][1]]);
      const cum = [0];
      for (let i = 1; i < clean.length; i++) cum.push(cum[i - 1] + Math.hypot(clean[i][0] - clean[i - 1][0], clean[i][1] - clean[i - 1][1]));
      return { points: clean, cum, length: cum[cum.length - 1], streets: names, legs, end: { x: B.x, z: B.z }, street: B.edge.name };
    };
    if (A.edge === B.edge && (B.s >= A.s || !A.edge.oneway)) return done(slice(A.edge, A.s, B.s), A.edge.name ? [A.edge.name] : [], [{ name: A.edge.name, i: 0 }]);
    // Dijkstra with a straight-line estimate (A*), from the two ends of the car's block.
    const goalX = B.x, goalZ = B.z, h = (id) => { const n = nodes.get(id); return Math.hypot(n.x - goalX, n.z - goalZ); };
    const best = new Map(), prev = new Map(), heap = new Heap();
    const offer = (id, cost, via) => { if (cost < (best.get(id) ?? Infinity)) { best.set(id, cost); prev.set(id, via); heap.push(cost + h(id), id); } };
    offer(A.edge.b, A.edge.length - A.s, null);
    offer(A.edge.a, A.s * (A.edge.oneway ? WRONG_WAY : 1), null);
    const endCost = (id) => (id === B.edge.a ? B.s : Infinity);
    const endCostBack = (id) => (id === B.edge.b ? (B.edge.length - B.s) * (B.edge.oneway ? WRONG_WAY : 1) : Infinity);
    let goal = null, goalCost = Infinity;
    const closed = new Set();
    while (heap.size) {
      const id = heap.pop();
      if (closed.has(id)) continue;
      closed.add(id);
      const cost = best.get(id);
      if (cost >= goalCost) break;
      const fin = Math.min(endCost(id), endCostBack(id));
      if (cost + fin < goalCost) { goalCost = cost + fin; goal = id; }
      for (const step of out.get(id) ?? []) if (!closed.has(step.to)) offer(step.to, cost + step.edge.length, { from: id, step });
    }
    if (goal === null) return null;
    const steps = [];
    for (let id = goal; prev.get(id); id = prev.get(id).from) steps.unshift(prev.get(id).step);
    const first = steps.length ? (steps[0].reverse ? steps[0].edge.b : steps[0].edge.a) : goal;
    points = first === A.edge.b ? slice(A.edge, A.s, A.edge.length) : slice(A.edge, A.s, 0);
    const names = A.edge.name ? [A.edge.name] : [], marks = [{ name: A.edge.name, i: 0 }];
    const say = (n) => { if (n && names[names.length - 1] !== n) names.push(n); };
    // (a new street begins at the first point of its edge, which is the corner where the last one ended)
    const mark = (n) => { if (n && marks[marks.length - 1].name !== n) marks.push({ name: n, i: points.length }); };
    for (const { edge, reverse } of steps) { mark(edge.name); points.push(...(reverse ? edge.points.slice().reverse() : edge.points)); say(edge.name); }
    mark(B.edge.name);
    points.push(...(endCost(goal) <= endCostBack(goal) ? slice(B.edge, 0, B.s) : slice(B.edge, B.edge.length, B.s)));
    say(B.edge.name);
    return done(points, names, marks);
  }

  return { snap, route, info: () => ({ edges: edges.length, nodes: nodes.size }) };
}

/** Where a point lies along a route: { s (metres from the start), d (metres off it), i (segment) }; `from` narrows the
 * search to the metres after a known place (the car only moves forward along its line). */
export function progressOn(route, x, z, from = 0, window = Infinity) {
  let best = { s: 0, d: Infinity, i: 1 };
  const { points, cum } = route;
  for (let i = 1; i < points.length; i++) {
    if (cum[i] < from - 30) continue;
    if (cum[i - 1] > from + window) break;
    const [ax, az] = points[i - 1], [bx, bz] = points[i], dx = bx - ax, dz = bz - az;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
    const d = Math.hypot(ax + t * dx - x, az + t * dz - z);
    if (d < best.d) best = { s: cum[i - 1] + t * (cum[i] - cum[i - 1]), d, i };
  }
  return best;
}

/** A distance to a place: "350 ft" or "1.5 mi" (units.mjs). */
export { distanceText } from '../units.mjs';
