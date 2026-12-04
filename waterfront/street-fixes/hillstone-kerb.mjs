// The Embarcadero beside 1800 Montgomery: the land-side kerb of the southbound carriageway.
//
// The fault. DataSF draws the southbound Embarcadero (c12559101) 14.7 m wide with three lanes. Its
// land-side edge runs along the back of the real sidewalk: on the restaurant block (footprint
// 201006.0004314) the edge is 0.37 m inside to 0.50 m outside the surveyed north-east wall, so the
// game's carriageway meets the dining-room windows and no sidewalk fits.
//
// The check. The City and County of San Francisco 2025 8 cm orthophoto, sampled across the edge at
// five points along the wall and two points past each end: the sidewalk runs 0 to 4.0 m (± 0.3 m)
// out from the game's edge line, then a green bike lane 1.7 m wide with a white line on its traffic
// side, then two travel lanes. The median side of the carriageway is where the game draws it. The
// photo is not shipped.
//
// The correction, and nothing else:
//  - c12559101 keeps its id, nodes, direction, end points and median edge. Its three interior
//    vertices move 2.0 m toward the median, its width goes from 14.7 m to 10.7 m and its lanes from
//    three to two, so its land-side kerb lies 4.0 m nearer the median. Traffic, the streamed curbs and
//    the lane paint all read the corrected record.
//  - The new sidewalk is the streamed curb strip at the new kerb plus a fill (index.js) from the
//    strip's back edge to 0.6 m past the old edge line, clipped 2 cm short of the restaurant wall.
//  - A green bike lane is painted along the new kerb.
// The restaurant footprint is not changed.

export const HILLSTONE_KERB = Object.freeze({
  edge: 'c12559101',
  /** The land-side kerb moves this far toward the median, metres. */
  inset: 4.0,
  lanes: 2,
  /** Sidewalk fill: out to this far past the old edge line, and this far short of a wall. */
  past: 0.6, wallGap: 0.02,
  /** Bike lane and its line, metres from the new kerb. */
  bike: 1.7, line: 0.12,
  source: 'City and County of San Francisco 2025 8 cm orthophoto (tile.sf.gov p2025_rgb8cm), sampled 2026-11-28; not shipped',
});

/** The DataSF record this correction was checked against, as public/tiles/sf/roads.json has it. */
export const DATASF_SOUTHBOUND = Object.freeze({
  a: 'n24881000', b: 'n34013000', widthM: 14.7, lanes: 3,
  points: Object.freeze([[-1053.28, -1240.19], [-1061.44, -1221.7], [-993.26, -1177.78], [-878.91, -1078.26], [-857.48, -1074.95]]),
});

const same = (p, q) => p.length === q.length && p.every((v, i) => Math.abs(v[0] - q[i][0]) <= 0.01 && Math.abs(v[1] - q[i][1]) <= 0.01);
const unit = (dx, dz) => { const l = Math.hypot(dx, dz); return [dx / l, dz / l]; };
/** Left of travel (toward the median on this one-way carriageway). */
const left = ([dx, dz]) => [dz, -dx];

/** The corrected points: interior vertices moved `shift` metres to the left of travel (mitred). */
export function shiftedPoints(points, shift) {
  const out = points.map((p) => [...p]);
  for (let i = 1; i < points.length - 1; i++) {
    // The end segments are DataSF's jogs into the median node: an interior vertex next to one
    // takes the normal of its straight neighbour only.
    const into = unit(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
    const from = unit(points[i + 1][0] - points[i][0], points[i + 1][1] - points[i][1]);
    let n;
    if (i === 1) n = left(from);
    else if (i === points.length - 2) n = left(into);
    else {
      const [ax, az] = left(into), [bx, bz] = left(from), [mx, mz] = unit(ax + bx, az + bz);
      const miter = 1 / Math.max(0.5, mx * ax + mz * az);
      n = [mx * miter, mz * miter];
    }
    out[i] = [Math.round((points[i][0] + n[0] * shift) * 100) / 100, Math.round((points[i][1] + n[1] * shift) * 100) / 100];
  }
  return out;
}

/**
 * roads.json with the correction applied: a new object, the input unchanged. A world without the
 * record (the dev city) and an already corrected file come back as they are; a record that differs
 * from DATASF_SOUTHBOUND throws, so a refreshed street file fails loudly.
 */
export function correctHillstoneKerb(roads) {
  const e = roads?.edges?.find((r) => r.id === HILLSTONE_KERB.edge);
  if (!e) return roads;
  const want = DATASF_SOUTHBOUND, width = want.widthM - HILLSTONE_KERB.inset;
  // (the two end points are the median nodes' jogs: the Embarcadero correction, run first,
  // joins them straight (embarcadero/junctions.mjs MEDIAN_JOGS); the interior vertices are this one's)
  const inner = (p) => p.slice(1, -1);
  const fixed = shiftedPoints(want.points, HILLSTONE_KERB.inset / 2);
  fixed[0] = [...e.points[0]]; fixed[fixed.length - 1] = [...e.points.at(-1)];
  if (e.widthM === width && same(e.points, fixed)) return roads;
  if (e.a !== want.a || e.b !== want.b || e.widthM !== want.widthM || e.lanes !== want.lanes || e.points.length !== want.points.length || !same(inner(e.points), inner(want.points))) {
    throw new Error(`street-fixes: ${HILLSTONE_KERB.edge} in roads.json is not the record the forecourt kerb correction was checked against`);
  }
  return { ...roads, edges: roads.edges.map((r) => (r === e ? { ...r, widthM: width, lanes: HILLSTONE_KERB.lanes, points: fixed } : r)) };
}

/** Is a streamed strip on the land side of the corrected carriageway? */
export function landSideStrip(seg, points = DATASF_SOUTHBOUND.points) {
  if (seg.edge !== HILLSTONE_KERB.edge) return false;
  let best = Infinity, dir = null;
  for (let i = 1; i < points.length; i++) {
    const [ax, az] = points[i - 1], [bx, bz] = points[i], dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
    const t = Math.max(0, Math.min(1, ((seg.a.x - ax) * dx + (seg.a.z - az) * dz) / l2));
    const d = (seg.a.x - ax - dx * t) ** 2 + (seg.a.z - az - dz * t) ** 2;
    if (d < best) { best = d; dir = unit(dx, dz); }
  }
  const [lx, lz] = left(dir);
  return seg.a.nx * lx + seg.a.nz * lz < 0;
}

/** Distance along the ray (x, z) + t (nx, nz), 0 < t <= max, to the first edge of a ring, or max. */
export function rayToRing(x, z, nx, nz, ring, max) {
  let best = max;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, az] = ring[j], [bx, bz] = ring[i], ex = bx - ax, ez = bz - az;
    const d = nx * ez - nz * ex;
    if (Math.abs(d) < 1e-12) continue;
    const t = ((ax - x) * ez - (az - z) * ex) / d, u = ((ax - x) * nz - (az - z) * nx) / d;
    if (t > 1e-9 && t < best && u >= 0 && u <= 1) best = t;
  }
  return best;
}

/**
 * The sidewalk fill behind each land-side strip: for both ends of the strip, the depth from its back
 * edge out to HILLSTONE_KERB.past beyond the old edge line, or to a wall less HILLSTONE_KERB.wallGap.
 * walls: footprints [[x, z], ...] that stop the fill. Returns [{seg, depth: [atA, atB]}].
 */
export function sidewalkFill(strips, walls) {
  const reach = HILLSTONE_KERB.inset + HILLSTONE_KERB.past;
  return strips.map((seg) => {
    const depth = [seg.a, seg.b].map((p) => {
      const x = p.x + p.nx * seg.width, z = p.z + p.nz * seg.width, max = reach - seg.width;
      let d = max;
      for (const ring of walls) d = Math.min(d, rayToRing(x, z, p.nx, p.nz, ring, max + HILLSTONE_KERB.wallGap) - HILLSTONE_KERB.wallGap);
      return Math.max(0, d);
    });
    return { seg, depth };
  });
}
