// Pier 39 West Park planted beds against the drawn roads (street repair row 16).
//
// The beds (grounds.json grass) were traced from the 2025 orthophoto; the road ribbons come from
// the DataSF centrelines (roads.json, half width = roadHalfWidth). Where the two disagree, a bed
// drawn 0.21 m over the ground covers the 0.20 m road ribbon and grass shows in the traffic lane
// (The Embarcadero eastbound c12562101, 2026-11-30 survey). The travel lane wins: the bed keeps
// only the ground outside every road ribbon, and a kerb runs along the cut.
//
// Pure: no three.js and no DOM. pier39/beds.json holds clipBeds(grounds.json grass, roads.json);
// beds.spec-node.mjs fails when it is out of step with the roads or a bed reaches a lane.

/**
 * Owner switch. true (default): the lane stays on its centreline and the beds are trimmed to it,
 * with a kerb on the cut. false: the beds as traced (grass shows in the eastbound lane).
 */
export const TRIM_BEDS_TO_LANES = true;
/** Extra clearance between a bed and the ribbon edge (m). 0: the bed meets the asphalt at the kerb line. */
export const BED_MARGIN_M = 0;
/** Kerb along a cut edge: width, and bottom and top over the ground (m); the road top is ~0.2 to 0.225. */
export const ISLAND_KERB = Object.freeze({ width: 0.22, bottom: 0.08, top: 0.42 });
/**
 * Raised sidewalk beside a ribbon (m, both sides), for the edges whose stone the beds meet. The
 * stone (waterfront/curbs.mjs CURB_WIDTH, top ~0.385 m) draws over a bed at 0.21 m, but the bed's
 * polygon offset pulls it through the stone, so the beds stop at the back of the sidewalk.
 * beds.spec-node.mjs checks the value against CURB_WIDTH.
 */
export const WALK_M = Object.freeze({ c12562101: 2.35 });

const cross = (a, b, p) => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
export const ringArea = (r) => { let s = 0; for (let i = 0; i < r.length; i++) { const a = r[i], b = r[(i + 1) % r.length]; s += a[0] * b[1] - b[0] * a[1]; } return s / 2; };
const ccw = (r) => (ringArea(r) < 0 ? [...r].reverse() : r);

export function pointInRing(x, z, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, zi] = ring[i], [xj, zj] = ring[j];
    if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

/** Half width of the drawn carriageway (src/render/roads.ts roadHalfWidth, kept in step). */
function halfWidth(e) {
  if (typeof e.widthM === 'number' && e.widthM > 0) return e.widthM / 2;
  const lanes = Math.max(1, e.lanes | 0), parking = e.kind === 'residential' || e.kind === 'collector' || e.kind === 'arterial' ? 4.8 : 0;
  return (lanes * 3.3 + parking) / 2;
}

/**
 * Every road's carriageway as convex quads, one per centreline segment, each lengthened a little
 * at both ends so a bend leaves no wedge. Freeways and ramps stand on their own decks: skipped.
 * `walk` (default true) widens the edges in WALK_M by their raised sidewalk.
 * `near` ([x0, z0, x1, z1]) keeps only the quads that reach that box.
 */
export function ribbonQuads(roads, { margin = BED_MARGIN_M, near = null, walk = true } = {}) {
  const out = [];
  for (const e of roads?.edges ?? []) {
    if (e.kind === 'freeway' || e.kind === 'ramp' || !Array.isArray(e.points)) continue;
    const w = halfWidth(e) + margin + (walk ? WALK_M[e.id] ?? 0 : 0), ext = Math.min(1, w * 0.25);
    for (let i = 1; i < e.points.length; i++) {
      const a = e.points[i - 1], b = e.points[i], dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz);
      if (!(L > 0.01)) continue;
      const tx = dx / L, tz = dz / L, nx = -tz * w, nz = tx * w;
      const ax = a[0] - tx * ext, az = a[1] - tz * ext, bx = b[0] + tx * ext, bz = b[1] + tz * ext;
      const ring = ccw([[ax - nx, az - nz], [bx - nx, bz - nz], [bx + nx, bz + nz], [ax + nx, az + nz]]);
      if (near && !ring.some(([x, z]) => x > near[0] - 2 * w - 1 && x < near[2] + 2 * w + 1 && z > near[1] - 2 * w - 1 && z < near[3] + 2 * w + 1)) continue;
      out.push({ edge: e.id, ring });
    }
  }
  return out;
}

/** Sutherland-Hodgman: the part of convex `poly` on the left of a->b (keep > 0) or the right (keep < 0). */
function clipHalf(poly, a, b, keep) {
  const out = [];
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i], q = poly[(i + 1) % poly.length], sp = cross(a, b, p) * keep, sq = cross(a, b, q) * keep;
    if (sp >= 0) out.push(p);
    if ((sp > 0 && sq < 0) || (sp < 0 && sq > 0)) { const t = sp / (sp - sq); out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]); }
  }
  return out.length >= 3 ? out : [];
}

/** Convex `poly` minus convex CCW `hole`: up to one convex piece per hole edge. */
function subtractConvex(poly, hole) {
  const pieces = [];
  let rest = poly;
  for (let i = 0; i < hole.length && rest.length; i++) {
    const a = hole[i], b = hole[(i + 1) % hole.length];
    const outside = clipHalf(rest, a, b, -1);
    if (outside.length && Math.abs(ringArea(outside)) > 1e-6) pieces.push(outside);
    rest = clipHalf(rest, a, b, 1);
  }
  return pieces;
}

/** Ear clipping for a simple ring (CCW): triangles as [a, b, c]. */
function triangulate(ring) {
  const pts = ccw(ring).slice(), tris = [];
  let guard = pts.length * pts.length;
  while (pts.length > 3 && guard-- > 0) {
    let cut = false;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[(i + pts.length - 1) % pts.length], b = pts[i], c = pts[(i + 1) % pts.length];
      if (cross(a, b, c) <= 1e-9) continue;
      if (pts.some((p) => p !== a && p !== b && p !== c && cross(a, b, p) >= 0 && cross(b, c, p) >= 0 && cross(c, a, p) >= 0)) continue;
      tris.push([a, b, c]); pts.splice(i, 1); cut = true; break;
    }
    if (!cut) break;
  }
  if (pts.length === 3) tris.push(pts);
  return tris;
}

const boxOf = (r) => r.reduce((b, [x, z]) => [Math.min(b[0], x), Math.min(b[1], z), Math.max(b[2], x), Math.max(b[3], z)], [Infinity, Infinity, -Infinity, -Infinity]);
const boxesMeet = (a, b) => a[0] <= b[2] && b[0] <= a[2] && a[1] <= b[3] && b[1] <= a[3];
const round = (p) => [Math.round(p[0] * 100) / 100, Math.round(p[1] * 100) / 100];

/**
 * The beds outside every road ribbon. A bed no ribbon reaches stays as it is (same ring); a bed a
 * ribbon reaches becomes convex pieces, and each stretch of ribbon edge inside the old bed becomes
 * a kerb run [[x, z], [x, z]] on the bed side. Pieces under `minArea` m2 are dropped.
 */
export function clipBeds(rings, roads, { margin = BED_MARGIN_M, minArea = 0.05 } = {}) {
  const beds = [], kerbs = [];
  for (const ring of rings) {
    const box = boxOf(ring), quads = ribbonQuads(roads, { margin, near: box }).filter((q) => boxesMeet(boxOf(q.ring), box));
    let pieces = [ring], touched = false;
    for (const q of quads) {
      const next = [];
      for (const piece of pieces) {
        if (!boxesMeet(boxOf(piece), boxOf(q.ring))) { next.push(piece); continue; }
        const parts = (piece === ring ? triangulate(ring) : [piece]).flatMap((t) => subtractConvex(t, q.ring));
        const kept = parts.reduce((s, p) => s + Math.abs(ringArea(p)), 0), was = Math.abs(ringArea(piece));
        if (piece === ring && Math.abs(kept - was) < 1e-6) { next.push(piece); continue; }
        if (piece !== ring && Math.abs(kept - was) < 1e-6) { next.push(piece); continue; }
        touched = true;
        next.push(...parts);
      }
      pieces = next;
    }
    if (!touched) { beds.push(ring); continue; }
    beds.push(...pieces.filter((p) => Math.abs(ringArea(p)) >= minArea).map((p) => p.map(round)));
    kerbs.push(...kerbRuns(ring, quads));
  }
  return { beds, kerbs };
}

/** The long edges of each quad, tested every 0.25 m; a run is kept where the old bed lies just outside it and no ribbon does. */
function kerbRuns(ring, quads) {
  const runs = [], STEP = 0.25, OUT = ISLAND_KERB.width / 2;
  const inRibbon = (x, z) => quads.some((q) => { const r = q.ring; for (let i = 0; i < r.length; i++) if (cross(r[i], r[(i + 1) % r.length], [x, z]) < 0) return false; return true; });
  for (const q of quads) {
    const r = q.ring, sides = [0, 1, 2, 3].map((i) => [r[i], r[(i + 1) % 4]]);
    const len = ([a, b]) => Math.hypot(b[0] - a[0], b[1] - a[1]);
    // The two long sides; r is CCW, so the outside of a side a->b is on its right.
    for (const [a, b] of sides.sort((p, s) => len(s) - len(p)).slice(0, 2)) {
      const L = len([a, b]); if (L < 0.5) continue;
      const tx = (b[0] - a[0]) / L, tz = (b[1] - a[1]) / L, ox = tz * OUT, oz = -tx * OUT;
      const n = Math.ceil(L / STEP), at = (s) => round([a[0] + tx * s, a[1] + tz * s]);
      let start = null;
      for (let k = 0; k < n; k++) {
        const s0 = (k / n) * L, s1 = ((k + 1) / n) * L, m = (s0 + s1) / 2, mx = a[0] + tx * m, mz = a[1] + tz * m;
        const ok = pointInRing(mx + ox, mz + oz, ring) && !inRibbon(mx + ox, mz + oz);
        if (ok && start === null) start = s0;
        if (!ok && start !== null) { if (s0 - start > 0.5) runs.push([at(start), at(s0)]); start = null; }
      }
      if (start !== null && L - start > 0.5) runs.push([at(start), at(L)]);
    }
  }
  return runs;
}

/** Area (m2) of the beds inside a road ribbon (and its WALK_M sidewalk unless walk is false), sampled on a `step` grid. */
export function bedOverRibbon(rings, roads, step = 0.25, { walk = true } = {}) {
  let area = 0;
  for (const ring of rings) {
    const box = boxOf(ring), quads = ribbonQuads(roads, { margin: 0, near: box, walk });
    for (let x = box[0] + step / 2; x < box[2]; x += step) for (let z = box[1] + step / 2; z < box[3]; z += step) {
      if (!pointInRing(x, z, ring)) continue;
      if (quads.some((q) => { const r = q.ring; for (let i = 0; i < r.length; i++) if (cross(r[i], r[(i + 1) % r.length], [x, z]) < -1e-9) return false; return true; })) area += step * step;
    }
  }
  return area;
}
