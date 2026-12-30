// The Panhandle: the park strip between Fell Street (north) and Oak Street (south), from Baker
// Street to Stanyan Street. Pure placement rules, no three.js. Everything is in the game's local
// metres (src/geo/project.ts) and deterministic (a seeded hash, no random numbers).
//
// data.json holds the park outline, its paths, courts, playground, benches, toilets and the
// McKinley Memorial from OpenStreetMap (ODbL), and the game's own road centre lines (roads.json)
// for the streets that bound and cross the park. The trees are not mapped one by one in OSM: they
// are placed here as the park is known for them, a dense double band of tall old eucalyptus,
// Monterey cypress and Monterey pine along Fell and Oak, with groups and open lawn between.
import data from './data.json' with { type: 'json' };

export const DATA = data;
export const PATH_WIDTH = { cycleway: 3.6, pedestrian: 3.2, footway: 2.1 };
/** Clearances, metres. */
const TRUNK_FROM_PATH = 2.6, TRUNK_FROM_CURB = 2.2, TRUNK_SPACING = 6.2;

const hash = (a, b, c = 0) => {
  let h = Math.imul((a | 0) ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul((b | 0) + 0x632be59b, 0xc2b2ae35) ^ Math.imul((c | 0) + 0x27d4eb2f, 0x165667b1);
  h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d); h ^= h >>> 12; h = Math.imul(h, 0x297a2d39); h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
};

export function insidePolygon(x, z, poly) {
  let c = false;
  for (let i = 0, k = poly.length - 1; i < poly.length; k = i++) {
    const [xi, zi] = poly[i], [xk, zk] = poly[k];
    if ((zi > z) !== (zk > z) && x < ((xk - xi) * (z - zi)) / (zk - zi) + xi) c = !c;
  }
  return c;
}
export function segmentDistance(x, z, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
  const t = l2 > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2)) : 0;
  return Math.hypot(x - ax - dx * t, z - az - dz * t);
}
export function polylineDistance(x, z, points) {
  let best = Infinity;
  for (let i = 1; i < points.length; i++) best = Math.min(best, segmentDistance(x, z, points[i - 1][0], points[i - 1][1], points[i][0], points[i][1]));
  return best;
}
const ringDistance = (x, z, ring) => (insidePolygon(x, z, ring) ? 0 : polylineDistance(x, z, [...ring, ring[0]]));

// The strip's axis, from the Fell Street centre line between Baker and Shrader.
const AXIS = (() => { const dx = -5173 + 4159, dz = 2587 - 2427, l = Math.hypot(dx, dz); return { ox: -4159, oz: 2427, ux: dx / l, uz: dz / l, nx: -dz / l, nz: dx / l }; })();
/** Strip coordinates: u along the park from Baker westward, v across from the Fell centre line southward. */
export function stripUV(x, z) {
  const dx = x - AXIS.ox, dz = z - AXIS.oz;
  return [dx * AXIS.ux + dz * AXIS.uz, -(dx * AXIS.nx + dz * AXIS.nz)];
}
export function stripXZ(u, v) {
  return [AXIS.ox + AXIS.ux * u - AXIS.nx * v, AXIS.oz + AXIS.uz * u - AXIS.nz * v];
}

const boxOf = (points) => points.reduce((b, [x, z]) => [Math.min(b[0], x), Math.min(b[1], z), Math.max(b[2], x), Math.max(b[3], z)], [Infinity, Infinity, -Infinity, -Infinity]);
/** A line in this box is at least so far from (x, z): one that cannot be nearer than the best so far is not measured. */
function atLeast(x, z, [x0, z0, x1, z1]) {
  const dx = Math.max(x0 - x, 0, x - x1), dz = Math.max(z0 - z, 0, z - z1);
  return Math.sqrt(dx * dx + dz * dz) - 1e-6; // (a micrometre for the rounding)
}
const roadBoxes = data.roads.map((r) => boxOf(r.points)), pathBoxes = data.paths.map((p) => boxOf(p.points));
/** Distance from (x, z) beyond the paved edge (back of sidewalk) of the nearest road; negative on pavement. */
export function curbClearance(x, z) {
  let best = Infinity;
  data.roads.forEach((r, i) => { if (atLeast(x, z, roadBoxes[i]) - r.half - r.walk < best) best = Math.min(best, polylineDistance(x, z, r.points) - r.half - r.walk); });
  return best;
}
export function pathClearance(x, z) {
  let best = Infinity;
  data.paths.forEach((p, i) => { if (atLeast(x, z, pathBoxes[i]) - PATH_WIDTH[p.kind] / 2 < best) best = Math.min(best, polylineDistance(x, z, p.points) - PATH_WIDTH[p.kind] / 2); });
  return best;
}
/** True on the park's ground: inside the park outline and off every road and its sidewalks. */
export function inPark(x, z, margin = 0) {
  return insidePolygon(x, z, data.outline) && curbClearance(x, z) >= margin;
}

export const MONUMENT = (() => { const m = data.points.find((p) => p.kind === 'memorial'); return { x: m.at[0], z: m.at[1], plaza: 8.5 }; })();
export const TOILETS = (() => { const t = data.points.find((p) => p.kind === 'toilets'); return { x: t.at[0], z: t.at[1] }; })();
export const FOUNTAINS = data.points.filter((p) => p.kind === 'drinking_water').map((p) => ({ x: p.at[0], z: p.at[1] }));

/** Courts as oriented rectangles: centre, long-axis bearing, length and width. */
export const COURTS = data.pitches.map((p) => {
  const r = p.ring.slice(0, 4), a = r[0], b = r[1], c = r[2];
  const ab = Math.hypot(b[0] - a[0], b[1] - a[1]), bc = Math.hypot(c[0] - b[0], c[1] - b[1]);
  const [p0, p1, w] = ab >= bc ? [a, b, bc] : [b, c, ab];
  const cx = r.reduce((s, q) => s + q[0], 0) / 4, cz = r.reduce((s, q) => s + q[1], 0) / 4;
  const length = Math.max(ab, bc);
  return { id: p.id, x: cx, z: cz, heading: Math.atan2(p1[0] - p0[0], -(p1[1] - p0[1])), length, width: w, full: length > 20, ring: r };
});
export const PLAYGROUND = (() => {
  const ring = data.playgrounds[0].ring;
  const x = ring.reduce((s, q) => s + q[0], 0) / ring.length, z = ring.reduce((s, q) => s + q[1], 0) / ring.length;
  return { x, z, ring };
})();
/** Things trees and furniture keep clear of: courts, playground, toilets, the monument plaza. */
function clearOfFeatures(x, z, extra = 0) {
  if (Math.hypot(x - MONUMENT.x, z - MONUMENT.z) < MONUMENT.plaza + extra) return false;
  if (Math.hypot(x - TOILETS.x, z - TOILETS.z) < 6 + extra) return false;
  for (const c of COURTS) if (ringDistance(x, z, c.ring) < 3 + extra) return false;
  if (ringDistance(x, z, PLAYGROUND.ring) < 3 + extra) return false;
  return true;
}

export const SPECIES = ['eucalyptus', 'cypress', 'pine', 'broadleaf'];
/**
 * Trees: a stratified jittered grid in strip coordinates, thinned by a density that is high in
 * two bands along Fell and Oak and patchy in the middle, then kept clear of paths, curbs and
 * features, at least TRUNK_SPACING apart. Each tree: [x, z, species index, height, crown scale, seed].
 */
export function plantTrees() {
  const cell = 4.2, THICK = 0.92, trees = [], grid = new Map();
  const key = (x, z) => Math.floor(x / TRUNK_SPACING) + ',' + Math.floor(z / TRUNK_SPACING);
  const crowded = (x, z) => {
    const ix = Math.floor(x / TRUNK_SPACING), iz = Math.floor(z / TRUNK_SPACING);
    for (let i = -1; i <= 1; i++) for (let k = -1; k <= 1; k++) for (const t of grid.get(ix + i + ',' + (iz + k)) ?? []) if (Math.hypot(t[0] - x, t[1] - z) < TRUNK_SPACING * (0.85 + 0.3 * hash(t[5], 7))) return true;
    return false;
  };
  const across = data.outline.map(([x, z]) => stripUV(x, z)[1]), v0 = Math.min(...across) - 0.01, v1 = Math.max(...across) + 0.01;
  for (let u = -40; u < 1260; u += cell) {
    for (let v = -10; v < 300; v += cell) {
      const iu = Math.round(u / cell), iv = Math.round(v / cell), chance = hash(iu, iv, 3), at = v + (hash(iu, iv, 2) - 0.5) * cell;
      if (chance > THICK || at < v0 || at > v1) continue; // (no place keeps this one, or it is beside the park: nothing to measure)
      const [x, z] = stripXZ(u + (hash(iu, iv, 1) - 0.5) * cell, at);
      if (!insidePolygon(x, z, data.outline)) continue;
      if (curbClearance(x, z) < TRUNK_FROM_CURB) continue;
      // Distance to the nearer long edge of the park.
      const [, vv] = stripUV(x, z);
      const north = curbFromSide(x, z, 'Fell St'), south = curbFromSide(x, z, 'Oak St');
      const edge = Math.min(north, south);
      const band = edge < 23 ? 1 : 0;
      const patch = 0.5 + 0.5 * Math.sin(u * 0.021 + 1.3) * Math.cos(u * 0.047 + vv * 0.09) + 0.25 * Math.sin(u * 0.11);
      const keep = band ? THICK : patch > 0.62 ? 0.55 : 0.04;
      if (chance > keep) continue;
      if (pathClearance(x, z) < TRUNK_FROM_PATH || !clearOfFeatures(x, z, 2)) continue;
      if (crowded(x, z)) continue;
      const r = hash(iu, iv, 4);
      // Eucalyptus and cypress make the bands; broadleaf trees mostly stand in the middle groups.
      const sp = band ? (r < 0.4 ? 0 : r < 0.6 ? 1 : r < 0.7 ? 2 : 3) : (r < 0.2 ? 0 : r < 0.32 ? 1 : r < 0.4 ? 2 : 3);
      const h = [[29, 42], [16, 24], [19, 27], [13, 21]][sp];
      const height = h[0] + (h[1] - h[0]) * hash(iu, iv, 5);
      const t = [Math.round(x * 10) / 10, Math.round(z * 10) / 10, sp, Math.round(height * 10) / 10, Math.round((0.85 + 0.3 * hash(iu, iv, 6)) * 100) / 100, (iu * 7919 + iv * 104729) >>> 0];
      trees.push(t);
      const k = key(x, z);
      if (!grid.has(k)) grid.set(k, []);
      grid.get(k).push(t);
    }
  }
  return trees;
}
let standing = null;
/** The same trees for everybody in the game: the park, its lawn and the people in it. (Planting them takes 22 ms on an M5 Max.) */
export const standingTrees = () => (standing ??= plantTrees());
function curbFromSide(x, z, name) {
  let best = Infinity;
  data.roads.forEach((r, i) => { if (r.name === name && atLeast(x, z, roadBoxes[i]) - r.half - r.walk < best) best = Math.min(best, polylineDistance(x, z, r.points) - r.half - r.walk); });
  return best;
}

/** Paths as ribbons: [{ kind, width, points }] with points resampled every `step` metres. */
export function pathRibbons(step = 2) {
  return data.paths.map((p) => ({ id: p.id, kind: p.kind, width: PATH_WIDTH[p.kind], points: resample(p.points, step) }));
}
export function resample(points, step) {
  const out = [points[0]];
  for (let i = 1; i < points.length; i++) {
    const [ax, az] = points[i - 1], [bx, bz] = points[i], l = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.ceil(l / step));
    for (let k = 1; k <= n; k++) out.push([ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n]);
  }
  return out;
}

/** Benches from OSM (with the mapped facing when there is one, else facing the nearest path). */
export function benches() {
  const compass = { N: 0, NE: 45, E: 90, SE: 135, S: 180, SW: 225, W: 270, NW: 315 };
  return data.points.filter((p) => p.kind === 'bench').map((p) => {
    const [x, z] = p.at;
    let heading;
    if (p.direction != null) heading = ((compass[p.direction] ?? Number(p.direction)) * Math.PI) / 180;
    else heading = facePath(x, z);
    return { x, z, heading };
  });
}
/** Bearing from (x, z) toward the nearest point of the nearest path. */
export function facePath(x, z) {
  let best = Infinity, tx = x, tz = z - 1;
  for (const p of data.paths) for (let i = 1; i < p.points.length; i++) {
    const [ax, az] = p.points[i - 1], [bx, bz] = p.points[i], dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
    const t = l2 > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2)) : 0;
    const d = Math.hypot(x - ax - dx * t, z - az - dz * t);
    if (d < best) { best = d; tx = ax + dx * t; tz = az + dz * t; }
  }
  return Math.atan2(tx - x, -(tz - z));
}

/** Lamps along the main paths, one about every 34 m, on alternate sides, clear of trees. */
export function lamps(trees) {
  const out = [];
  for (const p of data.paths) {
    if (p.kind === 'footway' && polyLength(p.points) < 60) continue;
    const pts = resample(p.points, 1);
    for (let i = 10, n = 0; i < pts.length - 5; i += 34, n++) {
      const [ax, az] = pts[i - 1], [bx, bz] = pts[i], l = Math.hypot(bx - ax, bz - az) || 1;
      const side = n % 2 ? 1 : -1, off = PATH_WIDTH[p.kind] / 2 + 0.9;
      const x = bx + (-(bz - az) / l) * off * side, z = bz + ((bx - ax) / l) * off * side;
      if (!inPark(x, z, 0.5) || !clearOfFeatures(x, z, 1)) continue;
      if (trees.some((t) => Math.hypot(t[0] - x, t[1] - z) < 1.6)) continue;
      if (out.some((q) => Math.hypot(q.x - x, q.z - z) < 18)) continue;
      out.push({ x, z, heading: Math.atan2(bx - ax, -(bz - az)) });
    }
  }
  return out;
}
const polyLength = (pts) => pts.reduce((s, p, i) => (i ? s + Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]) : 0), 0);

/** Bins: beside every third bench, 1.4 m to its right. */
export function bins(benchList) {
  return benchList.filter((_, i) => i % 3 === 1).map((b) => ({ x: b.x + Math.cos(b.heading) * 1.5, z: b.z + Math.sin(b.heading) * 1.5, heading: b.heading }));
}

/** Axis-aligned box that holds the park, for the ground grid. */
export function bounds(pad = 10) {
  const xs = data.outline.map((p) => p[0]), zs = data.outline.map((p) => p[1]);
  const r = (v, f) => f(v / 10) * 10;
  return [r(Math.min(...xs) - pad, Math.floor), r(Math.min(...zs) - pad, Math.floor), r(Math.max(...xs) + pad, Math.ceil), r(Math.max(...zs) + pad, Math.ceil)];
}
export { hash as siteHash };
