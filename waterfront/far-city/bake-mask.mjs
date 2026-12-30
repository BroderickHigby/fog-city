#!/usr/bin/env node
// Bakes the far city mask: one 2048 x 2048 RGBA image of the whole city, read by the far shader
// (shader.js) for streets, sidewalks, yards, street trees and building shade past the streamed tiles.
//
//   node waterfront/far-city/bake-mask.mjs            (from the game folder; needs magick and cwebp)
//   writes public/textures/far-city/city-mask.webp    (lossless, values kept under alpha)
//
// Layout (MASK in mask-layout.mjs): texel (i, k) is centred on x = x0 + (i + 0.5) * cell,
// z = z0 + (k + 0.5) * cell; row 0 is the north edge.
//   R  signed distance to the nearest road surface (kerb line), metres: 128 + d * 4, clamped
//   G  signed distance to the outline of the built area (the union of the footprints, party
//      walls between touching buildings left out), same coding; negative under a building
//   B  highest roof at or beside the texel, metres above sea level / MASK.heightStep (0: none)
//   A  255 - street tree canopy cover (the surveyed street trees, by crown size)
// Sources: public/tiles/sf (the game's own world files: roads.json, each tile's collider.json,
// street-trees.json). No download.
import { readFileSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ONE_MARKET_RECORDS, TOWERS } from '../city/one-market.mjs';
import { MASK, encodeDistance } from './mask-layout.mjs';
import { roadHalfWidth } from '../../src/render/roads.ts';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../..');
const TILES = path.join(ROOT, 'public/tiles/sf');
const OUT_DIR = path.join(ROOT, 'public/textures/far-city');
const N = MASK.size, CELL = MASK.spanM / N, RANGE = MASK.rangeM;
const texX = (x) => (x - MASK.x0) / CELL - 0.5, texZ = (z) => (z - MASK.z0) / CELL - 0.5;
const worldX = (i) => MASK.x0 + (i + 0.5) * CELL, worldZ = (k) => MASK.z0 + (k + 0.5) * CELL;
const clampI = (v) => Math.max(0, Math.min(N - 1, v));

function segDist(px, pz, ax, az, bx, bz) {
  const ex = bx - ax, ez = bz - az, l2 = ex * ex + ez * ez;
  let t = l2 > 0 ? ((px - ax) * ex + (pz - az) * ez) / l2 : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  return Math.hypot(px - (ax + ex * t), pz - (az + ez * t));
}
/** Lower `field` to (distance to the segment - offset) over the texels within `reach` of it. */
function stampSegment(field, ax, az, bx, bz, offset, reach) {
  const i0 = clampI(Math.floor(texX(Math.min(ax, bx) - reach))), i1 = clampI(Math.ceil(texX(Math.max(ax, bx) + reach)));
  const k0 = clampI(Math.floor(texZ(Math.min(az, bz) - reach))), k1 = clampI(Math.ceil(texZ(Math.max(az, bz) + reach)));
  for (let k = k0; k <= k1; k++) {
    const z = worldZ(k);
    for (let i = i0; i <= i1; i++) {
      const d = segDist(worldX(i), z, ax, az, bx, bz) - offset;
      if (d < field[k * N + i]) field[k * N + i] = d;
    }
  }
}
function inRing(x, z, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0], zi = ring[i][1], xj = ring[j][0], zj = ring[j][1];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

const t0 = Date.now();
const log = (s) => console.log(`[bake-mask ${((Date.now() - t0) / 1000).toFixed(1)} s] ${s}`);

// ---------------------------------------------------------------- roads
const roads = JSON.parse(readFileSync(path.join(TILES, 'roads.json'), 'utf8'));
const road = new Float32Array(N * N).fill(RANGE);
let segments = 0;
for (const e of roads.edges) {
  if (!Array.isArray(e.points)) continue;
  const hw = roadHalfWidth(e);
  if (!(hw > 0 && hw < 60)) continue;
  for (let i = 1; i < e.points.length; i++) {
    const a = e.points[i - 1], b = e.points[i];
    stampSegment(road, a[0], a[1], b[0], b[1], hw, hw + RANGE);
    segments++;
  }
}
log(`roads: ${roads.edges.length} edges, ${segments} segments`);

// ---------------------------------------------------------------- buildings
const manifest = JSON.parse(readFileSync(path.join(TILES, 'manifest.json'), 'utf8'));
const buildings = [];
const addBuilding = (ring, top) => {
  let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity, area2 = 0;
  for (let i = 0; i < ring.length; i++) {
    const [x, z] = ring[i], [x2, z2] = ring[(i + 1) % ring.length];
    if (x < minX) minX = x; if (x > maxX) maxX = x; if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
    area2 += x * z2 - x2 * z;
  }
  buildings.push({ ring, top, minX, minZ, maxX, maxZ, turn: area2 >= 0 ? 1 : -1 });
};
// The One Market towers stand where the game builds them, not where the survey has them.
const rebuilt = new Set(ONE_MARKET_RECORDS.map((r) => r.id));
for (const { ring, roof } of TOWERS) addBuilding(ring, roof);
for (const tile of manifest.tiles) {
  if (!tile.collider || !(tile.stats?.buildings > 0)) continue;
  const doc = JSON.parse(readFileSync(path.join(TILES, tile.collider), 'utf8'));
  for (const b of doc.buildings ?? []) {
    const ring = b.footprint;
    if (!Array.isArray(ring) || ring.length < 3 || !(b.topY > b.baseY)) continue;
    if (!rebuilt.has(b.id)) addBuilding(ring, b.topY);
  }
}
log(`buildings: ${buildings.length}`);
// A 16 m hash of the buildings, for the party wall test.
const HASH = 16, hash = new Map();
const hkey = (cx, cz) => cx * 100003 + cz;
buildings.forEach((b, id) => {
  for (let cx = Math.floor(b.minX / HASH); cx <= Math.floor(b.maxX / HASH); cx++) for (let cz = Math.floor(b.minZ / HASH); cz <= Math.floor(b.maxZ / HASH); cz++) {
    const k = hkey(cx, cz); let l = hash.get(k); if (!l) hash.set(k, (l = [])); l.push(id);
  }
});
const insideOther = (x, z, self) => {
  for (const id of hash.get(hkey(Math.floor(x / HASH), Math.floor(z / HASH))) ?? []) {
    if (id === self) continue;
    const b = buildings[id];
    if (x < b.minX || x > b.maxX || z < b.minZ || z > b.maxZ) continue;
    if (inRing(x, z, b.ring)) return true;
  }
  return false;
};
const edge = new Float32Array(N * N).fill(RANGE);   // distance to the built outline
const inside = new Uint8Array(N * N);
const height = new Float32Array(N * N);
let outer = 0, party = 0;
buildings.forEach((b, id) => {
  const ring = b.ring, n = ring.length;
  for (let i = 0; i < n; i++) {
    const [ax, az] = ring[i], [bx, bz] = ring[(i + 1) % n];
    const dx = bx - ax, dz = bz - az, L = Math.hypot(dx, dz);
    if (!(L > 0.05)) continue;
    // Outward normal, then three probes 0.75 m outside the edge: two inside a neighbour make it a party wall.
    const nx = (dz / L) * b.turn, nz = (-dx / L) * b.turn;
    let hits = 0;
    for (const f of [0.25, 0.5, 0.75]) if (insideOther(ax + dx * f + nx * 0.75, az + dz * f + nz * 0.75, id)) hits++;
    if (hits >= 2) { party++; continue; }
    outer++;
    stampSegment(edge, ax, az, bx, bz, 0, RANGE);
  }
  // Texels under the footprint, and the roof height at and just beside it.
  const i0 = clampI(Math.floor(texX(b.minX) - 1)), i1 = clampI(Math.ceil(texX(b.maxX) + 1));
  const k0 = clampI(Math.floor(texZ(b.minZ) - 1)), k1 = clampI(Math.ceil(texZ(b.maxZ) + 1));
  for (let k = k0; k <= k1; k++) {
    const z = worldZ(k);
    for (let i = i0; i <= i1; i++) {
      const x = worldX(i), at = k * N + i;
      let hit = inRing(x, z, ring);
      if (hit) inside[at] = 1;
      else for (let e = 0; e < n && !hit; e++) { const p = ring[e], r = ring[(e + 1) % n]; hit = segDist(x, z, p[0], p[1], r[0], r[1]) < CELL * 0.5; }
      if (hit && b.top > height[at]) height[at] = b.top;
    }
  }
});
log(`building edges: ${outer} outline, ${party} party walls`);

// ---------------------------------------------------------------- street trees
const treeDoc = JSON.parse(readFileSync(path.join(TILES, 'street-trees.json'), 'utf8'));
const canopy = new Float32Array(N * N);
for (const [, x, z, cls, h] of treeDoc.trees ?? []) {
  // Crown radius from the tree's height: a 6 m tree about 2.2 m, a 14 m tree about 4.5 m; palms are small.
  const r = cls === 2 ? 1.6 : Math.min(5, 1.0 + 0.25 * (h || 6));
  const cover = Math.min(1.4, (Math.PI * r * r) / (CELL * CELL));
  const fx = texX(x), fz = texZ(z), i = Math.floor(fx), k = Math.floor(fz), u = fx - i, v = fz - k;
  for (const [di, dk, w] of [[0, 0, (1 - u) * (1 - v)], [1, 0, u * (1 - v)], [0, 1, (1 - u) * v], [1, 1, u * v]]) {
    const ii = i + di, kk = k + dk;
    if (ii < 0 || kk < 0 || ii >= N || kk >= N) continue;
    canopy[kk * N + ii] += cover * w;
  }
}
log(`street trees: ${treeDoc.trees?.length ?? 0}`);

// ---------------------------------------------------------------- write
const rgba = Buffer.alloc(N * N * 4);
let roadTexels = 0, builtTexels = 0, treeTexels = 0;
for (let at = 0; at < N * N; at++) {
  rgba[at * 4] = encodeDistance(road[at]);
  rgba[at * 4 + 1] = encodeDistance(inside[at] ? -edge[at] : edge[at]);
  rgba[at * 4 + 2] = Math.max(0, Math.min(255, Math.round(height[at] / MASK.heightStep)));
  rgba[at * 4 + 3] = 255 - Math.round(255 * Math.min(1, canopy[at]));
  if (road[at] < 0) roadTexels++;
  if (inside[at]) builtTexels++;
  if (canopy[at] > 0.2) treeTexels++;
}
mkdirSync(OUT_DIR, { recursive: true });
const raw = path.join(OUT_DIR, 'city-mask.rgba'), png = path.join(OUT_DIR, 'city-mask.tmp.png'), webp = path.join(OUT_DIR, 'city-mask.webp');
writeFileSync(raw, rgba);
execFileSync('magick', ['-size', `${N}x${N}`, '-depth', '8', `rgba:${raw}`, '-define', 'png:color-type=6', png]);
execFileSync('cwebp', ['-quiet', '-lossless', '-exact', '-z', '9', png, '-o', webp]);
rmSync(raw); rmSync(png);
const share = (n) => `${((100 * n) / (N * N)).toFixed(1)} %`;
log(`wrote ${path.relative(ROOT, webp)}: road ${share(roadTexels)}, built ${share(builtTexels)}, trees ${share(treeTexels)} of ${N} x ${N} texels (${CELL.toFixed(2)} m each)`);
