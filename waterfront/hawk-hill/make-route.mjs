// The Hawk Hill ride's line, from OpenStreetMap ways (osm-lines.json, ODbL): the shortest way a bike may take from the
// Golden Gate Bridge Welcome Center over the bridge's WEST sidewalk (bikes only on weekends) and up Conzelman Road to
// the top of Hawk Hill. One-way streets are kept; the east sidewalk (shared with walkers) is left out.
// Pure: no files. make-data.mjs writes the result.
import { toLocal } from '../../src/geo/project.ts';

/** The places the ride is between, as OpenStreetMap puts them (lat, lon). */
export const PLACES = Object.freeze({
  // the Welcome Center's plaza, where the cycleway from the toll plaza ends
  welcome: [37.80773, -122.47543],
  // the top of Hawk Hill, where Conzelman Rd turns one way down to Point Bonita and the Coastal Trail meets it
  summit: [37.82700, -122.49927],
});

/** Ways the ride never takes. */
const NOT_FOR_THE_RIDE = (tags) => /East Sidewalk/.test(tags.name ?? '') || tags.bicycle === 'no' || tags.highway === 'steps' || tags.highway === 'footway';

/** Conzelman Rd from Alexander Ave up to McCullough Rd is two-way (cars and bikes climb it to Battery Spencer and Hawk
 *  Hill), but OpenStreetMap has only its downhill carriageway, tagged one way. Beyond the summit it is truly one way. */
const TWO_WAY = new Set([478930972, 1302287451, 1486414621, 970229546, 1486414622, 1486414623, 1486414624, 1486414625, 1486414626, 100591272, 1302287450, 1302287449, 514241767, 514241764, 514241765, 514241763]);

/** The graph of the ways: node id -> [{ to, cost, way, i, j }] (a way's nodes i to j). */
export function graphOf(ways, allow = (t) => !NOT_FOR_THE_RIDE(t)) {
  const where = new Map(), out = new Map();
  const link = (a, b, cost, way) => { if (!out.has(a)) out.set(a, []); out.get(a).push({ to: b, cost, way }); };
  for (const w of ways) {
    w.nodes.forEach((n, i) => where.set(n, toLocal(w.ll[i][0], w.ll[i][1])));
    if (!allow(w.tags)) continue;
    const one = TWO_WAY.has(w.id) ? 0 : w.tags.oneway === 'yes' ? 1 : w.tags.oneway === '-1' ? -1 : 0;
    for (let i = 1; i < w.nodes.length; i++) {
      const a = w.nodes[i - 1], b = w.nodes[i], p = where.get(a), q = where.get(b), d = Math.hypot(p.x - q.x, p.z - q.z);
      if (one >= 0) link(a, b, d, w.id);
      if (one <= 0) link(b, a, d, w.id);
    }
  }
  return { where, out };
}

const nearestNode = ({ where, out }, p) => {
  let best = null, d = Infinity;
  for (const [n, q] of where) { if (!out.has(n)) continue; const e = Math.hypot(q.x - p.x, q.z - p.z); if (e < d) { d = e; best = n; } }
  return { node: best, off: d };
};

/** The shortest path between two places: [{ x, z, node, way }]. */
export function shortestPath(graph, from, to) {
  const a = nearestNode(graph, from), b = nearestNode(graph, to);
  const dist = new Map([[a.node, 0]]), prev = new Map(), done = new Set();
  // (a few thousand nodes: a plain scan is quick enough and needs no heap)
  const open = new Set([a.node]);
  while (open.size) {
    let u = null, du = Infinity;
    for (const n of open) if (dist.get(n) < du) { du = dist.get(n); u = n; }
    open.delete(u); done.add(u);
    if (u === b.node) break;
    for (const e of graph.out.get(u) ?? []) {
      if (done.has(e.to)) continue;
      const nd = du + e.cost;
      if (nd < (dist.get(e.to) ?? Infinity)) { dist.set(e.to, nd); prev.set(e.to, { from: u, way: e.way }); open.add(e.to); }
    }
  }
  if (!dist.has(b.node)) throw new Error('no way from the Welcome Center to the summit');
  const path = [];
  for (let n = b.node; n !== undefined; n = prev.get(n)?.from) path.push({ ...graph.where.get(n), node: n, way: prev.get(n)?.way ?? null });
  path.reverse();
  return { path, length: dist.get(b.node), offStart: a.off, offEnd: b.off };
}

/** The ride's line from the Welcome Center to the summit. */
export function rideLine(ways) {
  const g = graphOf(ways);
  return shortestPath(g, toLocal(...PLACES.welcome), toLocal(...PLACES.summit));
}
