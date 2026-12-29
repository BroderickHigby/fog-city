// Mission Bay and China Basin buildings that the 2010 DataSF survey in public/tiles/sf predates
// (Chase Center, Uber's headquarters, the newer UCSF, Mission Rock and Mission Bay blocks).
// Input: an Overpass API answer (JSON, `out tags geom`) for buildings in
// 37.7620,-122.3990,37.7795,-122.3830. Output: waterfront/mission-bay/buildings.json.
// © OpenStreetMap contributors, ODbL (docs/data-sources.md).
//
//   node scripts/data/mission-bay-osm.mjs overpass.json > /tmp/b.json && mv /tmp/b.json waterfront/mission-bay/buildings.json
import { readFileSync, readdirSync } from 'node:fs';
import { toLocal } from '../../src/geo/project.ts';
import { pointInPolygon } from '../../src/sim/world.ts';
import { GONE_EDGES } from '../../waterfront/mission-bay/site.mjs';

const osm = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const tilesDir = new URL('../../public/tiles/sf/', import.meta.url);
const survey = [];
for (const name of readdirSync(tilesDir)) {
  const m = /^t(-?\d+)_(-?\d+)\.collider\.json$/.exec(name);
  if (!m || +m[1] < -2 || +m[1] > 2 || +m[2] < 3 || +m[2] > 7) continue;
  for (const b of JSON.parse(readFileSync(new URL(name, tilesDir))).buildings) survey.push(b.footprint);
}
const roads = JSON.parse(readFileSync(new URL('roads.json', tilesDir))).edges;

const ring = geom => geom.map(({ lat, lon }) => { const p = toLocal(lat, lon); return [Math.round(p.x * 100) / 100, Math.round(p.z * 100) / 100]; });
function outerOf(e) {
  if (e.type === 'way') return e.geometry ? ring(e.geometry) : null;
  const outer = e.members?.filter(m => m.role === 'outer' && m.geometry);
  if (!outer?.length) return null;
  // The longest closed outer ring (the yards and courts of a block are its inner rings).
  return outer.map(m => ring(m.geometry)).filter(r => r.length > 3 && r[0][0] === r.at(-1)[0] && r[0][1] === r.at(-1)[1]).sort((a, b) => b.length - a.length)[0] ?? null;
}
const area = r => r.reduce((s, [x, z], i) => { const [u, v] = r[(i + 1) % r.length]; return s + x * v - u * z; }, 0) / 2;
function samples(r) {
  const xs = r.map(p => p[0]), zs = r.map(p => p[1]), out = [];
  const step = Math.max(2, Math.sqrt(Math.abs(area(r))) / 9);
  for (let x = Math.min(...xs); x <= Math.max(...xs); x += step) for (let z = Math.min(...zs); z <= Math.max(...zs); z += step) if (pointInPolygon(x, z, r)) out.push([x, z]);
  return out;
}
const covered = (x, z) => survey.some(fp => pointInPolygon(x, z, fp));
function crossesRoad(r) {
  for (const e of roads) {
    if (GONE_EDGES.has(e.id)) continue;
    if (e.kind === 'freeway' || e.kind === 'ramp' || e.gradeSeparated || e.kind === 'path' || e.pedestrian) continue;
    for (const [x, z] of e.points) if (pointInPolygon(x, z, r)) return true;
    for (let i = 1; i < e.points.length; i++) {
      const [ax, az] = e.points[i - 1], [bx, bz] = e.points[i], L = Math.hypot(bx - ax, bz - az);
      for (let s = 2; s < L; s += 2) if (pointInPolygon(ax + (bx - ax) * s / L, az + (bz - az) * s / L, r)) return true;
    }
  }
  return false;
}
const num = v => { const n = parseFloat(String(v ?? '').replace(/[^0-9.]/g, '')); return Number.isFinite(n) && n > 0 ? n : null; };

const out = [];
for (const e of osm.elements) {
  const t = e.tags ?? {};
  if (!t.building || t.building === 'stadium' || t.building === 'roof' || t.building === 'construction') continue;
  const r = outerOf(e);
  if (!r) continue;
  const footprint = r.slice(0, -1);
  const a = Math.abs(area(footprint));
  if (a < 60) continue;
  const inside = samples(footprint);
  if (!inside.length) continue;
  const old = inside.filter(([x, z]) => covered(x, z)).length / inside.length;
  if (old > .2) continue; // in the survey already
  if (crossesRoad(footprint)) continue;
  const levels = num(t['building:levels']);
  // Unmapped heights: Mission Bay's blocks are mostly five to seven storeys over a tall ground floor;
  // a pavilion or a kiosk is one or two (marked `guess`).
  const mapped = num(t.height) ?? (levels ? levels * 3.6 + 1.2 : null);
  const height = mapped ?? (a > 1000 ? 22.8 : a > 300 ? 11.4 : 6);
  out.push({
    id: `osm-${e.type}-${e.id}`,
    ...(t.name ? { name: t.name } : {}),
    use: t.building,
    height: Math.round(height * 10) / 10,
    ...(levels ? { stories: levels } : {}),
    ...(mapped ? {} : { guess: true }),
    footprint,
  });
}
out.sort((p, q) => (p.id < q.id ? -1 : 1));
process.stdout.write(JSON.stringify({
  source: 'OpenStreetMap, Overpass API ' + (osm.osm3s?.timestamp_osm_base ?? ''),
  licence: 'ODbL 1.0, © OpenStreetMap contributors, https://www.openstreetmap.org/copyright',
  buildings: out,
}, null, 0).replace(/\{"id"/g, '\n{"id"') + '\n');
