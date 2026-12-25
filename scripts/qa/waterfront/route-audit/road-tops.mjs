// Is anything of the ground drawn over the road? Every 5 m along every street of the city, on the line and in the
// middle of each half, without a browser: the drawn asphalt of the tiles (split on the terrain and fitted as in the
// game) against the hillside, and against the sidewalks' stone.
//   node scripts/qa/waterfront/route-audit/road-tops.mjs [OUT.json]
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import * as THREE from 'three';
import { createTileLoader } from '../../../../src/render/gltf-loader.ts';
import { drapePavement } from '../../../../src/render/pavement-drape.ts';
import { decodeColliderPack } from '../../../../src/sim/pack.ts';
import { heightOnField, meshGroundHeight } from '../../../../src/sim/world.ts';
import { createNeighborhoodCurbs } from '../../../../waterfront/neighborhood-curbs.mjs';
import { correctMarineDriveGltf } from '../../../../waterfront/marine-drive/render.js';
import { correctPresidioTile } from '../../../../waterfront/presidio/pavement.js';
import { streetWidthSteps } from '../../../../waterfront/street-fixes/street-width-ribbons.js';
import { STEP_M, loadCity, streetsOf } from './city-lanes.mjs';

const dir = new URL('../../../../public/tiles/sf/', import.meta.url), CELL = 4, REACH_M = 40; // (a tile draws the streets that begin in it, past its border)
export const OVER_M = 0.1;

/** (x, z, near) => the height of the asphalt drawn there that is nearest to `near`, or null; for one tile. */
async function asphalt({ tileId: id, ground }, fields, roads, lift) {
  const b = fs.readFileSync(new URL(id + '.glb', dir)), gltf = await createTileLoader().parseAsync(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), '');
  const group = new THREE.Group(), cells = new Map(), v = new THREE.Vector3();
  group.name = 'tile:' + id;
  correctMarineDriveGltf(id, gltf.scene, ground);
  group.add(gltf.scene);
  group.updateMatrixWorld(true);
  gltf.scene.traverse((o) => { if (o.isMesh && o.name === 'roads') o.geometry = drapePavement(o.geometry, o.matrixWorld, fields) ?? o.geometry; });
  correctPresidioTile(group, fields);
  for (const step of streetWidthSteps(group, fields, roads)) void step;
  gltf.scene.traverse((o) => {
    if (!o.isMesh || o.name !== 'roads') return;
    const p = o.geometry.getAttribute('position'), index = o.geometry.index, n = index?.count ?? p.count;
    for (let i = 0; i < n; i += 3) {
      const t = [0, 1, 2].flatMap((k) => { v.fromBufferAttribute(p, index ? index.getX(i + k) : i + k).applyMatrix4(o.matrixWorld); return [v.x, v.y + lift(v.x, v.z), v.z]; });
      for (let x = Math.floor(Math.min(t[0], t[3], t[6]) / CELL); x <= Math.floor(Math.max(t[0], t[3], t[6]) / CELL); x++)
        for (let z = Math.floor(Math.min(t[2], t[5], t[8]) / CELL); z <= Math.floor(Math.max(t[2], t[5], t[8]) / CELL); z++) {
          const k = x + ',' + z;
          if (!cells.has(k)) cells.set(k, []);
          cells.get(k).push(t);
        }
    }
  });
  return (x, z) => {
    let top = null;
    for (const [ax, ay, az, bx, by, bz, cx, cy, cz] of cells.get(Math.floor(x / CELL) + ',' + Math.floor(z / CELL)) ?? []) {
      const d = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
      if (Math.abs(d) < 1e-9) continue;
      const a = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / d, b2 = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / d;
      if (a < -1e-4 || b2 < -1e-4 || a + b2 > 1.0001) continue;
      const y = a * ay + b2 * by + (1 - a - b2) * cy;
      if (top === null || y > top) top = y;
    }
    return top;
  };
}

/** {places, rows: [{edge, name, kind, x, z, what: 'ground' | 'sidewalk' | 'none', over}]} */
export async function roadTops({ world, roads, tables }) {
  const tiles = decodeColliderPack(fs.readFileSync(new URL('world.colliders.bin', dir))).tiles, fields = tiles.map((t) => t.ground);
  const curbs = createNeighborhoodCurbs(roads, world, { markings: tables.markings }), byTile = new Map(), rows = [], places = [];
  for (const e of streetsOf(roads)) for (let i = 1, left = STEP_M / 2; i < e.points.length; i++) {
    const [ax, az] = e.points[i - 1], [bx, bz] = e.points[i], l = Math.hypot(bx - ax, bz - az);
    for (; left < l; left += STEP_M) for (const side of [0, -0.5, 0.5]) {
      const off = side * e.widthM / 2, x = ax + (bx - ax) * left / l - (bz - az) / l * off, z = az + (bz - az) * left / l + (bx - ax) / l * off;
      const place = { e, x, z, y: null };
      places.push(place);
      for (const t of tiles) {
        const g = t.ground;
        if (x < g.x0 - REACH_M || z < g.z0 - REACH_M || x > g.x0 + (g.nx - 1) * g.cellSizeM + REACH_M || z > g.z0 + (g.nz - 1) * g.cellSizeM + REACH_M) continue;
        if (!byTile.has(t)) byTile.set(t, []);
        byTile.get(t).push(place);
      }
    }
    left -= l;
  }
  // (the game's corrections of the ground lift the asphalt with it: city.js prepareTile)
  const fieldAt = (x, z) => fields.find((g) => x >= g.x0 && z >= g.z0 && x < g.x0 + (g.nx - 1) * g.cellSizeM && z < g.z0 + (g.nz - 1) * g.cellSizeM);
  const lift = (x, z) => { const g = fieldAt(x, z), d = g ? meshGroundHeight(world, x, z) - heightOnField(g, x, z) : 0; return Number.isFinite(d) ? d : 0; };
  for (const [tile, list] of byTile) {
    if (!fs.existsSync(new URL(tile.tileId + '.glb', dir))) continue;
    const top = await asphalt(tile, fields, roads, lift);
    for (const p of list) { const y = top(p.x, p.z); if (y !== null && (p.y === null || y > p.y)) p.y = y; }
  }
  places.sort((a, b) => Math.floor(a.x / 64) - Math.floor(b.x / 64) || Math.floor(a.z / 64) - Math.floor(b.z / 64));
  for (const { e, x, z, y } of places) {
    const row = (what, over) => rows.push({ edge: e.id, name: e.name, kind: e.kind, x: Math.round(x * 10) / 10, z: Math.round(z * 10) / 10, what, over: Math.round(over * 100) / 100 });
    if (y === null) { row('none', 0); continue; }
    const ground = meshGroundHeight(world, x, z), stone = curbs.plannedStoneTop(x, z);
    if (ground - y > OVER_M) row('ground', ground - y);
    if (stone !== null && stone - y > OVER_M) row('sidewalk', stone - y);
  }
  return { places: places.length, rows };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { places, rows } = await roadTops(loadCity()), count = (what) => { const r = rows.filter((q) => q.what === what); return { places: r.length, streets: new Set(r.map((q) => q.edge)).size, worst: Math.max(0, ...r.map((q) => q.over)) }; };
  console.log(JSON.stringify({ places, ground: count('ground'), sidewalk: count('sidewalk'), none: count('none') }, null, 1));
  if (process.argv[2]) fs.writeFileSync(process.argv[2], JSON.stringify(rows.sort((a, b) => b.over - a.over)));
}
