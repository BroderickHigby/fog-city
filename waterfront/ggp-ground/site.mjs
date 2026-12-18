// Golden Gate Park ground: pure placement rules shared by the bake (make-mask.mjs), the drawn
// ground and kerbs, and the specs. No three.js. Local metres (src/geo/project.ts).
import { MASK } from './mask-codec.mjs';

/** Kerb dressing and path rules, metres. */
export const EDGE = Object.freeze({
  /** A path end this close to a drive's kerb line (and no nearer another path) is carried on to it. */
  carry: 7,
  /** The carried end stops this far inside the asphalt edge (under the road). */
  under: 0.3,
  /** No trunk within this of a drive's kerb line. */
  trunk: 3.2,
});

export function insidePolygon(x, z, poly) {
  let c = false;
  for (let i = 0, k = poly.length - 1; i < poly.length; k = i++) {
    const [xi, zi] = poly[i], [xk, zk] = poly[k];
    if ((zi > z) !== (zk > z) && x < ((xk - xi) * (z - zi)) / (zk - zi) + xi) c = !c;
  }
  return c;
}
/** Nearest point of a polyline: { d, x, z, tx, tz } (tx, tz: unit direction of that segment). */
export function nearestOnLine(x, z, pts) {
  let best = { d: Infinity, x: 0, z: 0, tx: 1, tz: 0 };
  for (let i = 1; i < pts.length; i++) {
    const [ax, az] = pts[i - 1], [bx, bz] = pts[i], dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
    if (!(l2 > 0)) continue;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2)), px = ax + dx * t, pz = az + dz * t, d = Math.hypot(x - px, z - pz);
    if (d < best.d) { const l = Math.sqrt(l2); best = { d, x: px, z: pz, tx: dx / l, tz: dz / l }; }
  }
  return best;
}

/** The game's drives in and round the park (roads.json edges, no freeways): [{ id, name, half, points, box }]. */
export function parkRoads(roadsDoc, pad = 40) {
  const out = [];
  for (const e of roadsDoc.edges ?? []) {
    if (e.kind === 'freeway' || e.kind === 'ramp' || !Array.isArray(e.points)) continue;
    const xs = e.points.map((p) => p[0]), zs = e.points.map((p) => p[1]);
    const box = [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)];
    if (box[2] < MASK.x0 - pad || box[0] > MASK.x1 + pad || box[3] < MASK.z0 - pad || box[1] > MASK.z1 + pad) continue;
    out.push({ id: e.id, name: e.name ?? '', half: (e.widthM ?? 8) / 2, points: e.points, box });
  }
  return out;
}
/** Distance from (x, z) to the nearest drive's kerb line (negative on the asphalt), with that drive. */
export function kerbDistance(roads, x, z) {
  let best = { d: Infinity, road: null, at: null };
  for (const r of roads) {
    const [x0, z0, x1, z1] = r.box;
    if (x < x0 - r.half - 30 || x > x1 + r.half + 30 || z < z0 - r.half - 30 || z > z1 + r.half + 30) continue;
    const n = nearestOnLine(x, z, r.points), d = n.d - r.half;
    if (d < best.d) best = { d, road: r, at: n };
  }
  return best;
}
export const treeClear = (roads) => (x, z) => kerbDistance(roads, x, z).d > EDGE.trunk;

/**
 * The park's paths for the ground: [{ id, kind, soft, width, points, extended }]. A path end near a
 * drive that no other path continues is carried on, square to the drive, to just under its asphalt.
 */
export function parkPaths(data, roads) {
  const ends = new Map(), key = (p) => Math.round(p[0]) + ',' + Math.round(p[1]);
  for (const p of data.paths) for (const q of p.p) ends.set(key(q), (ends.get(key(q)) ?? 0) + 1);
  return data.paths.map((p) => {
    const points = p.p.map((q) => [q[0], q[1]]);
    let extended = 0;
    for (const end of [0, 1]) {
      const q = end ? points.at(-1) : points[0];
      if ((ends.get(key(q)) ?? 0) > 1) continue;
      const k = kerbDistance(roads, q[0], q[1]);
      if (!(k.d > -0.2 && k.d < EDGE.carry)) continue;
      // from the end straight to the drive's centre line, stopping under the asphalt
      const dx = k.at.x - q[0], dz = k.at.z - q[1], l = Math.hypot(dx, dz) || 1;
      const go = k.d + EDGE.under, t = [q[0] + (dx / l) * go, q[1] + (dz / l) * go];
      if (end) points.push(t); else points.unshift(t);
      extended++;
    }
    return { id: p.id, kind: p.k, surface: p.s, soft: Boolean(p.soft), width: p.w, points, extended };
  });
}

/** A polyline resampled every `step` metres (the corners kept). */
export function resample(points, step) {
  const out = [points[0]];
  for (let i = 1; i < points.length; i++) {
    const [ax, az] = points[i - 1], [bx, bz] = points[i], n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / step));
    for (let k = 1; k <= n; k++) out.push([ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n]);
  }
  return out;
}
