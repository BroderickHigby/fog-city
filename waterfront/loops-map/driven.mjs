// The streets driven on the city map (waterfront/loops-map): the driven blocks as typed arrays of points, made again
// only when the streets module's version() moves, and the districts' lines (the percent under each name on the map,
// the rows of the side list). Pure: no DOM, no three.js, no clock.
//
// The map paints its ground picture again on every pan and zoom (playground/map.js paintBase). The driven blocks are
// part of that picture, so what it needs is ready to stroke: every point of every driven block in two flat arrays,
// and a box per block so a paint skips what is out of view. A new block makes the arrays again (a few thousand
// points a second at most, the city's 100,000 in about a millisecond); the arrays only grow, so nothing is thrown
// away while the player drives with the map open.
import { percentText } from '../streets-driven/rules.mjs';

/** The map's street classes (playground/map.js): the line over a driven block is as wide as its class. */
export const STREET = 0, MAIN = 1, FREEWAY = 2;
const MAIN_KINDS = new Set(['arterial', 'collector']), FREE_KINDS = new Set(['freeway', 'ramp']);
export const classOf = (kind) => (FREE_KINDS.has(kind) ? FREEWAY : MAIN_KINDS.has(kind) ? MAIN : STREET);

/**
 * The driven blocks, ready to draw. edgeOf(id) gives the road edge of an id ({ points: [[x, z], ...], kind }) or null.
 *   count        blocks in the cache
 *   xs, zs       their points, one block after another; block i has start[i] up to start[i + 1] - 1
 *   cls          block i's class (STREET, MAIN, FREEWAY)
 *   box          block i's box: x0, z0, x1, z1 at 4 * i
 *   update(version, ids)  makes the cache again from `ids` (the streets module's driven()) when `version` differs
 *                         from the one it was made for; returns true when it did. ids with no edge are skipped.
 *   seen(i, x0, z0, x1, z1)  block i's box meets that box
 */
export function createDrivenCache(edgeOf) {
  const c = {
    count: 0, points: 0, version: null, builds: 0, missing: 0,
    xs: new Float32Array(2048), zs: new Float32Array(2048), start: new Int32Array(257), cls: new Uint8Array(256), box: new Float32Array(1024),
  };
  const edges = [];
  function room(blocks, points) {
    if (blocks + 1 > c.start.length) {
      const n = Math.max(blocks + 1, c.start.length * 2);
      c.start = new Int32Array(n); c.cls = new Uint8Array(n); c.box = new Float32Array(n * 4);
    }
    if (points > c.xs.length) {
      const n = Math.max(points, c.xs.length * 2);
      c.xs = new Float32Array(n); c.zs = new Float32Array(n);
    }
  }
  c.update = (version, ids) => {
    if (version === c.version) return false;
    // (first the edges and their size, so the arrays are made at most once)
    edges.length = 0;
    let points = 0, missing = 0;
    for (const id of Array.isArray(ids) ? ids : []) {
      const e = edgeOf(id);
      if (!e || !Array.isArray(e.points) || e.points.length < 2) { missing++; continue; }
      edges.push(e); points += e.points.length;
    }
    room(edges.length, points);
    const { xs, zs, start, cls, box } = c;
    let p = 0;
    for (let i = 0; i < edges.length; i++) {
      const e = edges[i];
      start[i] = p; cls[i] = classOf(e.kind);
      let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
      for (const pt of e.points) {
        const x = pt[0], z = pt[1];
        xs[p] = x; zs[p] = z; p++;
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (z < z0) z0 = z;
        if (z > z1) z1 = z;
      }
      box[4 * i] = x0; box[4 * i + 1] = z0; box[4 * i + 2] = x1; box[4 * i + 3] = z1;
    }
    start[edges.length] = p;
    c.count = edges.length;
    edges.length = 0;
    c.points = p; c.missing = missing; c.version = version; c.builds++;
    return true;
  };
  c.seen = (i, x0, z0, x1, z1) => { const b = c.box, k = 4 * i; return b[k + 2] >= x0 && b[k] <= x1 && b[k + 3] >= z0 && b[k + 1] <= z1; };
  return c;
}

/** The text under a district's name on the map and in the side list: "62.3% driven", "Every block driven". */
export function districtLine(percent, done = false) {
  if (done || percent >= 100) return 'Every block driven';
  return percentText(percent) + ' driven';
}

/**
 * The districts as the map shows them, from the streets module's stats(): a Map id -> { id, name, percent, text
 * (the percent alone, as the Streets page writes it), line (districtLine), done, driven (blocks), blocks }.
 * Empty before the streets module is ready.
 */
export function districtRows(stats) {
  const rows = new Map();
  if (!stats?.ready) return rows;
  for (const d of stats.districts?.list ?? []) {
    if (!d || typeof d.id !== 'string') continue;
    const percent = Number.isFinite(d.percent) ? d.percent : 0;
    rows.set(d.id, { id: d.id, name: String(d.name ?? d.id), percent, text: d.done ? '100%' : percentText(percent), line: districtLine(percent, d.done), done: Boolean(d.done), driven: d.drivenBlocks ?? 0, blocks: d.blocks ?? 0 });
  }
  return rows;
}

/**
 * Where each district's name stands (playground/map.js puts it at the middle of the district's largest piece) and
 * its box: Map id -> { x, z, box: [x0, z0, x1, z1] }. districtsFile: districts.json ({ districts: [{ id, polygons }] }).
 */
export function districtPlaces(districtsFile) {
  const out = new Map();
  for (const d of districtsFile?.districts ?? []) {
    if (!d || typeof d.id !== 'string' || !Array.isArray(d.polygons)) continue;
    let best = null;
    const box = [Infinity, Infinity, -Infinity, -Infinity];
    for (const [outer] of d.polygons) {
      if (!Array.isArray(outer) || outer.length < 3) continue;
      let a = 0, cx = 0, cz = 0;
      for (let i = 0; i < outer.length; i++) {
        const p = outer[i], q = outer[(i + 1) % outer.length], w = p[0] * q[1] - q[0] * p[1];
        a += w; cx += (p[0] + q[0]) * w; cz += (p[1] + q[1]) * w;
        if (p[0] < box[0]) box[0] = p[0];
        if (p[1] < box[1]) box[1] = p[1];
        if (p[0] > box[2]) box[2] = p[0];
        if (p[1] > box[3]) box[3] = p[1];
      }
      if (a !== 0 && Math.abs(a) > (best?.a ?? 0)) best = { a: Math.abs(a), x: cx / (3 * a), z: cz / (3 * a) };
    }
    if (best) out.set(d.id, { x: best.x, z: best.z, box });
  }
  return out;
}

function inRing(x, z, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, zi] = ring[i], [xj, zj] = ring[j];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}
/** The id of the district at (x, z), or null (in the bay, past the city line). */
export function districtAt(districtsFile, x, z) {
  for (const d of districtsFile?.districts ?? []) {
    const b = d?.bbox;
    if (Array.isArray(b) && (x < b[0] || x > b[2] || z < b[1] || z > b[3])) continue;
    for (const [outer, ...holes] of d?.polygons ?? []) if (Array.isArray(outer) && inRing(x, z, outer) && !holes.some((h) => inRing(x, z, h))) return d.id;
  }
  return null;
}

/**
 * The side list's order: the district the player is in first, then the nearest (by where its name stands), then by
 * name. rows: districtRows(...) values; places: districtPlaces(...); here: { x, z } or null; hereId: districtAt(...).
 */
export function sideOrder(rows, places, here = null, hereId = null) {
  const d = (r) => { const p = places.get(r.id); return p && here ? Math.hypot(p.x - here.x, p.z - here.z) : Infinity; };
  return [...rows].map((r) => ({ r, d: d(r) })).sort((a, b) => (b.r.id === hereId) - (a.r.id === hereId) || a.d - b.d || (a.r.name < b.r.name ? -1 : a.r.name > b.r.name ? 1 : 0)).map((o) => o.r);
}

/** The point halfway along a line of points ([[x, z], ...]): where the streets module counts a block. */
export function middleOf(points) {
  if (!Array.isArray(points) || points.length < 2) return null;
  let total = 0;
  for (let i = 1; i < points.length; i++) total += Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
  let left = total / 2;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i], l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (left <= l && l > 0) return [a[0] + ((b[0] - a[0]) * left) / l, a[1] + ((b[1] - a[1]) * left) / l];
    left -= l;
  }
  return [points[0][0], points[0][1]];
}

/**
 * The middle of every block that counts, made once (the side list's "Nearest new street"): { n, ids, names, xs, zs }.
 * edges: roads.edges; counts(id): the streets module's counts().
 */
export function blockMiddles(edges, counts) {
  const ids = [], names = [], xs = [], zs = [];
  for (const e of Array.isArray(edges) ? edges : []) {
    if (!e || typeof e.id !== 'string' || !counts(e.id)) continue;
    const m = middleOf(e.points);
    if (!m) continue;
    ids.push(e.id); names.push(typeof e.name === 'string' ? e.name : ''); xs.push(m[0]); zs.push(m[1]);
  }
  return { n: ids.length, ids, names, xs: Float64Array.from(xs), zs: Float64Array.from(zs) };
}

/** The index of the nearest block not driven yet to (x, z) in blockMiddles(...), or -1 (all driven, or no place). */
export function nearestUndriven(mids, isDriven, x, z) {
  if (!mids || !Number.isFinite(x) || !Number.isFinite(z)) return -1;
  let best = -1, bd = Infinity;
  for (let i = 0; i < mids.n; i++) {
    const dx = mids.xs[i] - x, dz = mids.zs[i] - z, d = dx * dx + dz * dz;
    if (d < bd && !isDriven(mids.ids[i])) { bd = d; best = i; }
  }
  return best;
}
