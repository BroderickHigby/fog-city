// Which walls carry a painting (pure; run by make-walls.mjs): long side walls of corner shops, workshops and
// apartment houses that a driver sees free from the road.
import { cleanRing, inside, ringArea } from '../city-air/roof-detail.mjs';
import { GROUND_FLOOR, streetFacing } from '../street-life/plan.mjs';
import { PAINTINGS, WALL } from './plan.mjs';

/** Districts with paintings, and the most walls in each. */
export const SHARE = Object.freeze({
  'Mission': 30, 'Bernal Heights': 5, 'Potrero Hill': 6, 'South of Market': 9, 'Bayview Hunters Point': 8, 'Excelsior': 6, 'Outer Mission': 3,
  'Haight Ashbury': 4, 'Hayes Valley': 3, 'Western Addition': 5, 'Castro/Upper Market': 3, 'North Beach': 3, 'Tenderloin': 4, 'Inner Sunset': 3,
  'Sunset/Parkside': 4, 'Outer Richmond': 4, 'Inner Richmond': 4, 'Portola': 2, 'Noe Valley': 2,
});
const BUSY = { arterial: 3, collector: 2, residential: 0.6 };
const round = (v) => Math.round(v * 100) / 100;

/** Every wall that fits: { id, face, a, b, low, foot, top, district, score, x, z }. `a` to `b` runs left to right as seen from the street. */
export function candidates({ world, meta, ground, index, district, shops, trees, skip }) {
  const byShop = new Map(), cells = new Map(), CELL = 24, key = (x, z) => Math.floor(x / CELL) + ',' + Math.floor(z / CELL);
  for (const s of shops) { if (!byShop.has(s.buildingId)) byShop.set(s.buildingId, []); byShop.get(s.buildingId).push(s); }
  for (const [, x, z] of trees) { const k = key(x, z); if (!cells.has(k)) cells.set(k, []); cells.get(k).push([x, z]); }
  const out = [];
  for (const tile of world.tiles) for (const b of tile.buildings) {
    const use = String(meta.get(b.id)?.use ?? '').toLowerCase();
    if (skip(b.id) || b.underY !== undefined || String(b.id).endsWith('-tower') || !(b.topY - b.baseY > WALL.leastHeight) || b.topY - b.baseY > WALL.mostHeight) continue;
    if (!(use in GROUND_FLOOR) && !((meta.get(b.id)?.units ?? 1) >= 3)) continue;
    const pts = cleanRing(b.footprint);
    if (!pts || Math.abs(ringArea(pts)) < 90) continue;
    const home = district(pts[0][0], pts[0][1]);
    if (!SHARE[home]) continue;
    const ccw = ringArea(pts) > 0, faces = [];
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i], q = pts[(i + 1) % pts.length], len = Math.hypot(q[0] - p[0], q[1] - p[1]);
      if (len < 5) continue;
      const ux = (q[0] - p[0]) / len, uz = (q[1] - p[1]) / len, mx = (p[0] + q[0]) / 2, mz = (p[1] + q[1]) / 2;
      let nx = ccw ? uz : -uz, nz = ccw ? -ux : ux;
      if (inside(pts, mx + nx * 0.1, mz + nz * 0.1)) { nx = -nx; nz = -nz; }
      const street = streetFacing(index, mx, mz, ux, uz, nx, nz);
      if (street) faces.push({ i, p, q, len, ux, uz, nx, nz, mx, mz, edge: index.edges[street.edge], sidewalk: street.sidewalk });
    }
    // The other street of the corner keeps the doors: a house needs one front without a painting.
    if (new Set(faces.map((f) => f.edge.name ?? f.edge.id)).size < 2) continue;
    for (const f of faces) {
      if (f.len < WALL.leastLength || f.len > WALL.mostLength || !BUSY[f.edge.kind]) continue;
      if ((byShop.get(b.id) ?? []).some((s) => Math.abs((s.x - f.mx) * f.nx + (s.z - f.mz) * f.nz) < 2.5 && Math.abs((s.x - f.mx) * f.ux + (s.z - f.mz) * f.uz) < f.len / 2 + 1)) continue;
      const heights = Array.from({ length: 9 }, (_, k) => ground(f.p[0] + (f.q[0] - f.p[0]) * k / 8 + f.nx * 0.3, f.p[1] + (f.q[1] - f.p[1]) * k / 8 + f.nz * 0.3));
      const low = Math.min(...heights), foot = Math.max(...heights), top = Math.min(b.topY - WALL.roof, low + WALL.mostHeight);
      if (b.topY - low > WALL.mostHeight || foot - low > WALL.mostSlope || top - foot < WALL.leastHeight - WALL.roof) continue;
      // Trees in front hide it: at most one for each 10 m of wall.
      let hidden = 0;
      for (let a = -1; a <= 1; a++) for (let c = -1; c <= 1; c++) for (const [x, z] of cells.get((Math.floor(f.mx / CELL) + a) + ',' + (Math.floor(f.mz / CELL) + c)) ?? []) {
        const o = (x - f.mx) * f.nx + (z - f.mz) * f.nz, s = (x - f.mx) * f.ux + (z - f.mz) * f.uz;
        if (o > 0 && o < f.sidewalk + 2 && Math.abs(s) < f.len / 2 + 2) hidden++;
      }
      if (hidden > f.len / 10) continue;
      // Seen from the street, left to right.
      const [a, c] = f.nz * f.ux - f.nx * f.uz > 0 ? [f.p, f.q] : [f.q, f.p];
      const near = faces.some((o) => o !== f && ['arterial', 'collector'].includes(o.edge.kind));
      out.push({ id: b.id, face: f.i, a, b: c, low: round(low), foot: round(foot), top: round(top), district: home, street: f.edge.name ?? null, x: f.mx, z: f.mz,
        score: BUSY[f.edge.kind] + (near ? 2.2 : 0) + Math.min(f.len, 24) / 8 + Math.min(top - foot, 9) / 6 - hidden * 0.8 + (use === 'industrial' ? 0.6 : 0) });
    }
  }
  return out;
}

/** The best walls first, spread over the city; each painting far from its twin. */
export function chooseWalls(found) {
  const left = { ...SHARE }, out = [];
  for (const w of [...found].sort((p, q) => q.score - p.score || (p.id < q.id ? -1 : 1))) {
    if (!left[w.district] || out.some((o) => o.id === w.id || Math.hypot(o.x - w.x, o.z - w.z) < WALL.apart)) continue;
    const shape = Math.hypot(w.a[0] - w.b[0], w.a[1] - w.b[1]) / (w.top - w.foot);
    // The painting used least so far that has no twin within reach; long ones go to long walls.
    const options = PAINTINGS.map((p, k) => ({ k, used: out.filter((o) => o.art === k).length, twin: Math.min(Infinity, ...out.filter((o) => o.art === k).map((o) => Math.hypot(o.x - w.x, o.z - w.z))), fit: Math.abs(Math.log(shape / 2)) }))
      .filter((o) => o.twin > WALL.twin).sort((p, q) => p.used - q.used || p.k - q.k);
    if (!options.length) continue;
    left[w.district]--;
    out.push({ ...w, art: options[0].k });
  }
  return out.map(({ id, face, a, b, low, foot, top, art, district, street, x, z }) => ({ id, face, a, b, low, foot, top, art, district, street, x: round(x), z: round(z) }));
}
