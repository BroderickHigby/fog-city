// The Caltrain terminal at 4th and King and its yard: track centrelines, platforms and buffer
// stops. Input: an Overpass API answer (JSON, `out tags geom`) for railway=rail|platform|
// buffer_stop in 37.7690,-122.4060,37.7790,-122.3925. Output: waterfront/caltrain/yard.json.
// © OpenStreetMap contributors, ODbL (docs/data-sources.md).
//
//   node scripts/data/caltrain-yard-osm.mjs overpass.json > /tmp/y.json && mv /tmp/y.json waterfront/caltrain/yard.json
import { readFileSync } from 'node:fs';
import { toLocal } from '../../src/geo/project.ts';

const osm = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const at = ({ lat, lon }) => { const p = toLocal(lat, lon); return [Math.round(p.x * 100) / 100, Math.round(p.z * 100) / 100]; };
// Up to 16th St: the main line south of there runs out of Mission Bay.
const inside = ([x, z]) => x > -720 && x < -40 && z > 2040 && z < 2830;
const tracks = [], platforms = [], buffers = [];
for (const e of osm.elements) {
  const t = e.tags ?? {};
  if (e.type === 'node' && t.railway === 'buffer_stop') {
    const p = at(e);
    if (inside(p)) buffers.push(p);
  } else if (e.type === 'way' && t.railway === 'rail' && e.geometry) {
    const points = e.geometry.map(at);
    if (!points.some(inside)) continue;
    tracks.push({ id: 'osm-way-' + e.id, ...(t.name ? { name: t.name } : {}), service: t.service ?? 'main', points });
  } else if (e.type === 'way' && (t.railway === 'platform' || t.public_transport === 'platform') && !t.operator && t.ref && e.geometry) {
    const ring = e.geometry.map(at);
    if (ring.every(inside)) platforms.push({ id: 'osm-way-' + e.id, ref: t.ref, ring: ring.slice(0, -1) });
  }
}
const byId = (p, q) => (p.id < q.id ? -1 : 1);
tracks.sort(byId); platforms.sort(byId); buffers.sort((p, q) => p[0] - q[0] || p[1] - q[1]);
process.stdout.write(JSON.stringify({
  source: 'OpenStreetMap, Overpass API ' + (osm.osm3s?.timestamp_osm_base ?? ''),
  licence: 'ODbL 1.0, © OpenStreetMap contributors, https://www.openstreetmap.org/copyright',
  tracks, platforms, buffers,
}).replace(/\{"id"/g, '\n{"id"') + '\n');
