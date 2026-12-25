import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as T from 'three';
import { prepareWorld } from '../world.mjs';
import { createNeighborhoodCurbs } from '../neighborhood-curbs.mjs';
import { createTreeClearance } from '../street-canopy/clearance.mjs';
import { clearStreetTree } from '../street-canopy/trunks.mjs';
import { correctDoloresRoads, medianBeds, medianPalms, bedPlants, registerDoloresPalms, BED_END, DOLORES } from './plan.mjs';
import { bedSurface, createPlantedMedians } from './index.js';

const file = (n) => readFileSync(new URL('../../public/tiles/sf/' + n, import.meta.url)), json = (n) => JSON.parse(file(n));
const source = json('roads.json'), markings = json('street-markings.json');
const { world, roads, route } = prepareWorld(file('world.colliders.bin'), source, json('boundary.json'));
const beds = medianBeds(roads), dolores = beds.filter((b) => b.lawn);

test('only the inner side of Dolores Street moves: nodes, ends and outer curbs stay', () => {
  const before = new Map(source.edges.map((e) => [e.id, e])), after = correctDoloresRoads(source);
  let changed = 0;
  for (const e of after.edges) {
    const b = before.get(e.id);
    if (e === b) continue;
    changed++;
    assert.equal(e.name, DOLORES.name); assert.equal(e.a, b.a); assert.equal(e.b, b.b);
    assert.deepEqual([e.points[0], e.points.at(-1)], [b.points[0], b.points.at(-1)]);
    assert.ok(e.widthM >= DOLORES.least && e.widthM < b.widthM);
    const [[ax, az], [bx, bz]] = [b.points[1], b.points[2]], l = Math.hypot(bx - ax, bz - az), right = [-(bz - az) / l, (bx - ax) / l];
    const moved = (e.points[1][0] - ax) * right[0] + (e.points[1][1] - az) * right[1];
    assert.ok(Math.abs(moved + e.widthM / 2 - b.widthM / 2) < 0.03, e.id + ': the outer curb moved');
  }
  assert.ok(changed > 45, String(changed));
  assert.equal(correctDoloresRoads(after), after, 'once');
});

test('Dolores Street has its strip on every block, a stone curb round it, and at least three other streets have beds', () => {
  assert.ok(dolores.reduce((n, b) => n + b.rows.at(-1).s - b.rows[0].s, 0) > 1500);
  assert.ok(new Set(beds.map((b) => b.street)).size >= 5);
  const curbs = createNeighborhoodCurbs(roads, world, { route, markings });
  for (const bed of dolores.filter((_, i) => i % 5 === 0)) for (const r of bed.rows.filter((_, i) => i % 6 === 3)) for (const u of [-1, -0.6, 0.6, 1]) {
    const x = r.x + r.nx * r.half * u, z = r.z + r.nz * r.half * u;
    assert.ok(curbs.plannedContact(x, z) > 0.15, `no stone under the grass at ${x.toFixed(0)}, ${z.toFixed(0)}`);
  }
});

test('every palm stands on the grass, clear of the road, and in a row', () => {
  const palms = medianPalms(beds), clear = createTreeClearance(roads, markings, () => 0);
  assert.ok(palms.length > 110 && palms.length < 180, String(palms.length));
  const table = registerDoloresPalms({ world: 'sf', classes: ['broadleaf', 'conifer', 'palm'], trees: [] }, roads);
  assert.equal(table.trees.length, palms.length);
  for (const row of table.trees) assert.ok(clearStreetTree(clear, row, table.classes), 'in a road: ' + row);
  for (let i = 1; i < palms.length; i++) { const d = Math.hypot(palms[i][0] - palms[i - 1][0], palms[i][1] - palms[i - 1][1]); assert.ok(d > 9, String(d)); }
});

test('beds end before the crossings; plants stay low and inside; at most three draws', () => {
  for (const bed of beds) assert.ok(bed.rows[0].s >= BED_END);
  for (const bed of beds) for (const [x, z, height, wide] of bedPlants(bed)) {
    assert.ok(height < 0.9);
    const r = bed.rows.reduce((a, b) => (Math.hypot(b.x - x, b.z - z) < Math.hypot(a.x - x, a.z - z) ? b : a));
    assert.ok(Math.abs((x - r.x) * r.nx + (z - r.z) * r.nz) + wide <= r.half + 0.25, bed.id);
  }
  const { xyz, index } = bedSurface([beds[0], dolores[0]], () => 10), g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(xyz, 3)); g.setIndex(index); g.computeVertexNormals();
  for (let i = 0; i < g.attributes.normal.count; i++) assert.ok(g.attributes.normal.getY(i) > 0.9, 'faces up');
  const scene = new T.Group(), drawn = createPlantedMedians(scene, roads, () => 10, { material: () => new T.MeshStandardMaterial() }), at = beds.find((b) => b.street === 'Webster St').rows[4];
  const start = performance.now(); drawn.update({ x: at.x, z: at.z }); const ms = performance.now() - start;
  const meshes = []; drawn.root.traverse((o) => { if (o.isMesh && o.visible) meshes.push(o); });
  assert.ok(meshes.length >= 2 && meshes.length <= 3); assert.ok(drawn.info().plants > 50); assert.ok(ms < 60, String(ms));
});
