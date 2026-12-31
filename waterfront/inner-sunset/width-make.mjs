// Makes width-rows.json: the Inner Sunset streets whose width in the road graph is not the width of the real street,
// measured from three DataSF datasets (issue: see width.mjs). Run it again only to re-measure:
//
//   node waterfront/inner-sunset/width-make.mjs <folder with the three downloads>
//
// The folder holds the full JSON answers of (each `https://data.sf.gov/resource/<id>.json?$limit=200000`):
//   h8n7-e4ns.json  Right of Way Polygons (San Francisco Public Works, PDDL 1.0)
//   4g86-grxu.json  Sidewalk Widths (SFMTA, 2014, PDDL 1.0)
//   emxt-b6yg.json  Curbs and Islands (DataSF, 2016, PDDL 1.0)
//
// Two measures of each street's kerb-to-kerb width, at 30, 40, 50, 60 and 70 % of its length, square to its centre line:
//   A. the right of way's width there, less the sidewalk widths of the SFMTA table;
//   B. the distance between the nearest kerb lines on the two sides.
// A street is corrected only where A and B agree within 1.5 m, B varies by under 2 m along it, and their mean differs
// from the graph's width by 1.5 m or more. The width is that mean, to 0.1 m.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { toLocal } from '../../src/geo/project.ts';
import { decodeColliderPack } from '../../src/sim/pack.ts';

const dir = process.argv[2];
if (!dir) throw new Error('usage: node waterfront/inner-sunset/width-make.mjs <download folder>');
const read = (f) => JSON.parse(readFileSync(join(dir, f), 'utf8'));
const tiles = new URL('../../public/tiles/sf/', import.meta.url);
const roads = JSON.parse(readFileSync(new URL('roads.json', tiles), 'utf8'));
const district = JSON.parse(readFileSync(new URL('districts.json', tiles), 'utf8')).districts.find((d) => d.id === 'inner-sunset');

const xy = ([lon, lat]) => { const p = toLocal(lat, lon); return [p.x, p.z]; };
const inRing = ([x, z], ring) => { let c = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const [xi, zi] = ring[i], [xj, zj] = ring[j]; if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) c = !c; } return c; };
const inPolys = (p, polys) => polys.some((poly) => inRing(p, poly[0]) && !poly.slice(1).some((h) => inRing(p, h)));
// Distance along the ray (o + t·d, t in [0, max]) to segment ab, or null.
const hit = (o, d, a, b, max) => {
  const ex = b[0] - a[0], ez = b[1] - a[1], den = d[0] * ez - d[1] * ex;
  if (Math.abs(den) < 1e-12) return null;
  const t = ((a[0] - o[0]) * ez - (a[1] - o[1]) * ex) / den, u = ((a[0] - o[0]) * d[1] - (a[1] - o[1]) * d[0]) / den;
  return t >= 0 && t <= max && u >= 0 && u <= 1 ? t : null;
};
const median = (v) => { const s = [...v].sort((a, b) => a - b); return s.length % 2 ? s[s.length >> 1] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2; };

// Right of way, by street (cnn): rings in world metres.
const row = new Map();
for (const r of read('h8n7-e4ns.json')) {
  const polys = r.the_geom.coordinates.map((poly) => poly.map((ring) => ring.map(xy)));
  row.set(r.cnn, [...(row.get(r.cnn) ?? []), ...polys]);
}
// Sidewalks, by street: metres on each side ('Both' counts twice).
const walks = new Map();
for (const r of read('4g86-grxu.json')) {
  const f = Number(r.sidewalk_f);
  if (!Number.isFinite(f)) continue;
  walks.set(r.cnn, { ...(walks.get(r.cnn) ?? {}), [r.side ?? 'Both']: f * 0.3048 });
}
const walkSum = (w) => { if (!w) return null; if (w.Both != null) return 2 * w.Both; const v = Object.values(w); return v.length >= 2 ? v.reduce((a, b) => a + b, 0) : 2 * v[0]; };
// Kerb lines, as segments in a 50 m grid.
const CELL = 50, grid = new Map(), cell = (x, z) => `${Math.floor(x / CELL)},${Math.floor(z / CELL)}`;
for (const r of read('emxt-b6yg.json')) {
  if (!['CURBS', 'CURBS_ALT', 'ISLANDS'].includes(r.layer)) continue;
  const lines = r.the_geom.type === 'LineString' ? [r.the_geom.coordinates] : r.the_geom.coordinates;
  for (const line of lines) {
    const p = line.map(xy);
    for (let i = 1; i < p.length; i++) {
      const s = [p[i - 1], p[i]], cells = new Set();
      for (let k = 0; k <= 4; k++) cells.add(cell(s[0][0] + (s[1][0] - s[0][0]) * k / 4, s[0][1] + (s[1][1] - s[0][1]) * k / 4));
      for (const c of cells) { if (!grid.has(c)) grid.set(c, []); grid.get(c).push(s); }
    }
  }
}
const kerbs = (x, z) => { const out = new Set(), cx = Math.floor(x / CELL), cz = Math.floor(z / CELL); for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const s of grid.get(`${cx + i},${cz + j}`) ?? []) out.add(s); return out; };

const at = (pts, f) => {
  const len = []; let total = 0;
  for (let i = 1; i < pts.length; i++) { const l = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); len.push(l); total += l; }
  let goal = f * total;
  for (let i = 0; i < len.length; i++) {
    if (goal <= len[i] || i === len.length - 1) { const t = Math.min(1, goal / len[i]), a = pts[i], b = pts[i + 1]; return { p: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], d: [(b[0] - a[0]) / len[i], (b[1] - a[1]) / len[i]], total }; }
    goal -= len[i];
  }
};

// The game's own building footprints: a street is only widened where its new kerb leaves 2 m and more of sidewalk in front of
// every building along it (as on Arguello Boulevard).
const SIDEWALK_MIN_M = 2;
const pack = decodeColliderPack(new Uint8Array(readFileSync(new URL('world.colliders.bin', tiles))));
const walls = [];
for (const t of pack.tiles) for (const b of t.buildings) for (let i = 0; i < b.footprint.length; i++) walls.push([b.footprint.at(i - 1), b.footprint[i], b.id]);
const wallGrid = new Map();
for (const w of walls) for (let k = 0; k <= 4; k++) { const c = cell(w[0][0] + (w[1][0] - w[0][0]) * k / 4, w[0][1] + (w[1][1] - w[0][1]) * k / 4); if (!wallGrid.has(c)) wallGrid.set(c, new Set()); wallGrid.get(c).add(w); }
/** Least room from the centre line to a building beside the block, corners included. */
const room = (pts) => {
  let least = Infinity;
  for (let i = 1; i < pts.length; i++) {
    const [ax, az] = pts[i - 1], [bx, bz] = pts[i], dx = bx - ax, dz = bz - az, L = Math.hypot(dx, dz);
    const near = new Set();
    for (let s = 0; s <= L; s += 10) { const x = ax + dx * s / L, z = az + dz * s / L, cx = Math.floor(x / CELL), cz = Math.floor(z / CELL); for (let u = -1; u <= 1; u++) for (let v = -1; v <= 1; v++) for (const w of wallGrid.get(`${cx + u},${cz + v}`) ?? []) near.add(w); }
    for (const [p, q] of near) for (let k = 0; k <= 10; k++) {
      const x = p[0] + (q[0] - p[0]) * k / 10, z = p[1] + (q[1] - p[1]) * k / 10, t = ((x - ax) * dx + (z - az) * dz) / L;
      if (t < 0 || t > L) continue;
      least = Math.min(least, Math.hypot(x - (ax + dx / L * t), z - (az + dz / L * t)));
    }
  }
  return least;
};
// (the junction ends of a corrected street are laid again by street-widths-make.mjs; a pole there must not land in a wall)
const crowded = new Set();

// Held by hand: Noriega St's block into 19th Ave (c9652000). The signal pole the pipeline sets on 19th Ave's leg for the wider
// street stands in the corner building (street-widths.spec-node.mjs). It waits for 19th Ave's own width.
// Also held: the blocks whose narrower corners leave a road that is no longer level from curb to curb
// (city-surfaces/road-level.json may only shrink): Pacheco St into 14th Ave (c10086000, c10087000) and Fanning Way
// (c5405000) on the Golden Gate Heights slope, and Kirkham St's two blocks at 14th Ave (c7851000, c7852000), whose
// smaller corner bumps Lurline St. They wait for the road levelling to reach those hills.
const HELD = new Set(['c9652000', 'c10086000', 'c10087000', 'c5405000', 'c7851000', 'c7852000']);

const rows = [], seen = [];
for (const e of roads.edges) {
  if (HELD.has(e.id) || ['freeway', 'ramp'].includes(e.kind) || !e.points.every((p) => inPolys(p, district.polygons))) continue;
  const polys = row.get(e.cnn), walk = walkSum(walks.get(e.cnn));
  const A = [], B = [];
  for (const f of [0.3, 0.4, 0.5, 0.6, 0.7]) {
    const { p, d, total } = at(e.points, f);
    if (total < 40) break;
    const n = [-d[1], d[0]];
    const side = (s) => {
      const dir = [n[0] * s, n[1] * s];
      let row = null, kerb = null;
      for (const poly of polys ?? []) for (const ring of poly) for (let i = 1; i < ring.length; i++) { const t = hit(p, dir, ring[i - 1], ring[i], 60); if (t != null && (row == null || t < row)) row = t; }
      for (const [a, b] of kerbs(p[0], p[1])) { const t = hit(p, dir, a, b, 35); if (t != null && (kerb == null || t < kerb)) kerb = t; }
      return { row, kerb };
    };
    const l = side(1), r = side(-1);
    if (polys && walk != null && l.row != null && r.row != null && inPolys(p, polys)) A.push(l.row + r.row - walk);
    if (l.kerb != null && r.kerb != null) B.push(l.kerb + r.kerb);
  }
  seen.push({ e, A, B });
  if (A.length < 3 || B.length < 3) continue;
  const a = median(A), b = median(B), spread = Math.max(...B) - Math.min(...B), real = Math.round((a + b) / 2 * 10) / 10;
  if (Math.abs(a - b) >= 1.5 || spread >= 2 || Math.abs(real - e.widthM) < 1.5) continue;
  if (real > e.widthM && room(e.points) - real / 2 < SIDEWALK_MIN_M) { crowded.add(e.id); continue; }
  rows.push({ id: e.id, a: e.a, b: e.b, name: e.name, lanes: e.lanes, was: e.widthM, widthM: real, rightOfWayLessSidewalks: +a.toFixed(2), kerbToKerb: +b.toFixed(2), points: e.points });
}
// A street keeps one width along the district: where three or more of its blocks were corrected to the same width, its other
// blocks with the same graph width take it too, if every measure there that exists is within 1.5 m of it (a short block between
// two corners, under 40 m, has none and follows its neighbours).
const streets = new Map();
for (const r of rows) { const k = `${r.name}|${r.was}`; streets.set(k, [...(streets.get(k) ?? []), r.widthM]); }
const done = new Set(rows.map((r) => r.id));
for (const { e, A, B } of seen) {
  const ws = streets.get(`${e.name}|${e.widthM}`);
  if (done.has(e.id) || !ws || ws.length < 3) continue;
  const w = median(ws), all = [...A, ...B];
  if (!all.every((v) => Math.abs(v - w) < 1.5)) continue;
  if (!all.length && Math.hypot(...e.points.at(-1).map((v, i) => v - e.points[0][i])) >= 40) continue;
  if (w > e.widthM && room(e.points) - w / 2 < SIDEWALK_MIN_M) { crowded.add(e.id); continue; }
  rows.push({ id: e.id, a: e.a, b: e.b, name: e.name, lanes: e.lanes, was: e.widthM, widthM: w, rightOfWayLessSidewalks: A.length ? +median(A).toFixed(2) : null, kerbToKerb: B.length ? +median(B).toFixed(2) : null, points: e.points, followsStreet: true });
}
// A street widened on only one or two blocks would read as a bulge: those blocks stay as they are.
const wider = {};
for (const r of rows) if (r.widthM > r.was) (wider[r.name] ??= []).push(r.id);
for (const ids of Object.values(wider)) if (ids.length < 3) for (const id of ids) { crowded.add(id); rows.splice(rows.findIndex((r) => r.id === id), 1); }
rows.sort((p, q) => p.name.localeCompare(q.name) || p.id.localeCompare(q.id));
writeFileSync(new URL('./width-rows.json', import.meta.url), JSON.stringify({ measured: new Date().toISOString().slice(0, 10), rows }, null, 1) + '\n');
const by = {}; for (const r of rows) (by[r.name] ??= []).push(r.widthM);
console.log(rows.length, 'streets corrected;', crowded.size, 'left as they are: a building within 2 m of the new kerb, or too few blocks of their street'); for (const [k, v] of Object.entries(by)) console.log(k, v.length, 'widths', [...new Set(v)].join(' '));
