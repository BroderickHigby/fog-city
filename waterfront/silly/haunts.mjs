// Where else the Sasquatch is seen: the wooded parts of the city, on whichever street the player drives there. Pure.
// (His home is Washington Boulevard in the Presidio: waterfront/wild/bigfoot.js.)

/** x, z, r: a wood and how far it reaches (m). */
export const HAUNTS = Object.freeze([
  { id: 'park-west', name: 'Golden Gate Park, west end', x: -9250, z: 2890, r: 1000 },
  { id: 'park-middle', name: 'Golden Gate Park, Stow Lake', x: -7240, z: 2780, r: 900 },
  { id: 'mount-sutro', name: 'Mount Sutro', x: -5560, z: 4160, r: 600 },
  { id: 'mount-davidson', name: 'Mount Davidson', x: -5350, z: 6350, r: 500 },
  { id: 'glen-canyon', name: 'Glen Canyon', x: -4330, z: 6100, r: 550 },
  { id: 'mclaren', name: 'McLaren Park', x: -2220, z: 8490, r: 850 },
  { id: 'buena-vista', name: 'Buena Vista Park', x: -4200, z: 3000, r: 350 },
  { id: 'lake-merced', name: 'Lake Merced', x: -8730, z: 7770, r: 1100 },
  { id: 'stern-grove', name: 'Stern Grove', x: -7410, z: 6550, r: 450 },
  { id: 'lands-end', name: 'Lincoln Park', x: -9170, z: 1280, r: 600 },
  { id: 'presidio-east', name: 'Presidio, Lover\'s Lane', x: -5650, z: 280, r: 550 },
]);
export const hauntAt = (x, z, more = 0) => HAUNTS.find((h) => Math.hypot(h.x - x, h.z - z) < h.r + more) ?? null;

const lengthOf = (pts) => { let l = 0; for (let i = 1; i < pts.length; i++) l += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); return l; };
/** The streets of one haunt, for streetAt(). */
export const streetsOf = (roads, h) => roads.edges.filter((e) => !e.gradeSeparated && !e.bridge && !e.pedestrian && e.kind !== 'ramp' && e.kind !== 'alley' && e.points.some(([x, z]) => Math.hypot(x - h.x, z - h.z) < h.r + 150));
/** The street under (x, z) as one line, with what goes on straight ahead at both ends: { points, id } or null. */
export function streetAt(edges, x, z, { least = 170, most = 700 } = {}) {
  let best = null, off = 11;
  for (const e of edges) for (let i = 1; i < e.points.length; i++) {
    const [ax, az] = e.points[i - 1], [bx, bz] = e.points[i], l2 = (bx - ax) ** 2 + (bz - az) ** 2 || 1, u = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / l2)), d = Math.hypot(ax + (bx - ax) * u - x, az + (bz - az) * u - z);
    if (d < off) { off = d; best = e; }
  }
  if (!best) return null;
  const used = new Set([best.id]);
  let points = best.points.map((p) => [...p]), a = best.a, b = best.b;
  const grow = (node, end, before) => {
    let pick = null, turn = 0.6;
    for (const e of edges) {
      if (used.has(e.id) || (e.a !== node && e.b !== node)) continue;
      const pts = e.a === node ? e.points : [...e.points].reverse(), dx = end[0] - before[0], dz = end[1] - before[1], ex = pts[1][0] - pts[0][0], ez = pts[1][1] - pts[0][1];
      const k = (dx * ex + dz * ez) / ((Math.hypot(dx, dz) || 1) * (Math.hypot(ex, ez) || 1)) + (e.name === best.name ? 0.15 : 0);
      if (k > turn) { turn = k; pick = { e, pts, far: e.a === node ? e.b : e.a }; }
    }
    if (pick) used.add(pick.e.id);
    return pick;
  };
  for (let i = 0; i < 12 && lengthOf(points) < most; i++) { const g = grow(b, points[points.length - 1], points[points.length - 2]); if (!g) break; points.push(...g.pts.slice(1).map((p) => [...p])); b = g.far; }
  for (let i = 0; i < 12 && lengthOf(points) < most * 1.6; i++) { const g = grow(a, points[0], points[1]); if (!g) break; points.unshift(...g.pts.slice(1).map((p) => [...p]).reverse()); a = g.far; }
  return lengthOf(points) < least ? null : { points, id: best.id };
}
