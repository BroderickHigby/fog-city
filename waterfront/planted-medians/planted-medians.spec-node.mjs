import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as T from 'three';
import { prepareWorld } from '../world.mjs';
import { createNeighborhoodCurbs } from '../neighborhood-curbs.mjs';
import { createTreeClearance } from '../street-canopy/clearance.mjs';
import { clearStreetTree } from '../street-canopy/trunks.mjs';
import { correctMedianRoads, medianBeds, medianPalms, bedPlants, registerDoloresPalms, BED_END, WIDENED } from './plan.mjs';
import { bedSurface, createPlantedMedians } from './index.js';

const file = (n) => readFileSync(new URL('../../public/tiles/sf/' + n, import.meta.url)), json = (n) => JSON.parse(file(n));
const source = json('roads.json'), markings = json('street-markings.json');
const { world, roads, route } = prepareWorld(file('world.colliders.bin'), source, json('boundary.json'));
const beds = medianBeds(roads), dolores = beds.filter((b) => b.lawn);

test('only the inner side of Dolores Street and five more moves: nodes, ends and outer curbs stay', () => {
  const before = new Map(source.edges.map((e) => [e.id, e])), after = correctMedianRoads(source);
  let changed = 0;
  for (const e of after.edges) {
    const b = before.get(e.id);
    if (e === b) continue;
    changed++;
    assert.ok(WIDENED[e.name], e.name); assert.equal(e.a, b.a); assert.equal(e.b, b.b);
    assert.deepEqual([e.points[0], e.points.at(-1)], [b.points[0], b.points.at(-1)]);
    assert.ok(e.widthM >= WIDENED[e.name].least - 0.01 && e.widthM < b.widthM);
    const [[ax, az], [bx, bz]] = [b.points[1], b.points[2]], l = Math.hypot(bx - ax, bz - az), right = [-(bz - az) / l, (bx - ax) / l];
    const moved = (e.points[1][0] - ax) * right[0] + (e.points[1][1] - az) * right[1];
    assert.ok(Math.abs(moved + e.widthM / 2 - b.widthM / 2) < 0.03, e.id + ': the outer curb moved');
  }
  assert.ok(changed > 150, String(changed));
  assert.equal(correctMedianRoads(after), after, 'once');
});

test('Dolores Street has its strip on every block, a stone curb round it, and at least six other streets have beds, Geary too', () => {
  assert.ok(dolores.reduce((n, b) => n + b.rows.at(-1).s - b.rows[0].s, 0) > 1500);
  assert.ok(new Set(beds.map((b) => b.street)).size >= 7);
  const long = (name) => beds.filter((b) => b.street === name).reduce((n, b) => n + b.rows.at(-1).s - b.rows[0].s, 0);
  for (const [name, m] of [['Geary Blvd', 1500], ['Van Ness Ave', 700], ['Sunset Blvd', 1500]]) assert.ok(long(name) > m, name + ' ' + long(name));
  const curbs = createNeighborhoodCurbs(roads, world, { route, markings });
  let good = 0, all = 0;
  for (const bed of [...dolores.filter((_, i) => i % 5 === 0), ...beds.filter((b, i) => !b.lawn && i % 6 === 0)]) for (const r of bed.rows.filter((_, i) => i % 6 === 3)) {
    all++;
    if ([-1, -0.6, 0.6, 1].every((u) => curbs.plannedContact(r.x + r.nx * r.half * u, r.z + r.nz * r.half * u) > 0.15)) good++; else assert.ok(!bed.lawn, bed.id);
  }
  // (the few others lie on a junction patch: the renderer leaves them out, `bare`)
  assert.ok(all > 150 && good > all * 0.85, good + ' of ' + all);
});

test('a row without stone under it carries no soil and no plants', () => {
  const bed = structuredClone(beds.find((b) => b.street === 'Geary Blvd' && b.rows.length > 12)), whole = bedSurface([bed], () => 0).index.length, plants = bedPlants(bed).length;
  bed.rows[5].bare = true;
  assert.equal(bedSurface([bed], () => 0).index.length, whole - 2 * 24); assert.ok(bedPlants(bed).length < plants);
});

test('every palm stands on the grass, clear of the road, and in a row', () => {
  const palms = medianPalms(beds), clear = createTreeClearance(roads, markings, () => 0);
  assert.ok(palms.length > 110 && palms.length < 180, String(palms.length));
  const table = registerDoloresPalms({ world: 'sf', classes: ['broadleaf', 'conifer', 'palm'], trees: [] }, roads);
  assert.ok(table.trees.length > palms.length * 0.95 && table.trees.length <= palms.length);
  for (const row of table.trees) assert.ok(clearStreetTree(clear, row, table.classes), 'in a road: ' + row);
  for (let i = 1; i < palms.length; i++) { const d = Math.hypot(palms[i][0] - palms[i - 1][0], palms[i][1] - palms[i - 1][1]); assert.ok(d > 9, String(d)); }
});

test('beds end before the crossings; plants stay low and inside; at most three draws', () => {
  for (const bed of beds) assert.ok(bed.rows[0].s >= BED_END);
  for (const bed of beds) for (const [x, z, height, wide] of bedPlants(bed)) {
    assert.ok(height < 0.9);
    const r = bed.rows.reduce((a, b) => (Math.hypot(b.x - x, b.z - z) < Math.hypot(a.x - x, a.z - z) ? b : a));
    assert.ok(Math.abs((x - r.x) * r.nx + (z - r.z) * r.nz) + wide <= r.half + 0.42, [bed.id, bed.street, r.half, wide, (x - r.x) * r.nx + (z - r.z) * r.nz].join());
  }
  const { xyz, index } = bedSurface([beds[0], dolores[0]], () => 10), g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(xyz, 3)); g.setIndex(index); g.computeVertexNormals();
  for (let i = 0; i < g.attributes.normal.count; i++) assert.ok(g.attributes.normal.getY(i) > 0.9, 'faces up');
  const scene = new T.Group(), drawn = createPlantedMedians(scene, roads, () => 10, { material: () => new T.MeshStandardMaterial() }), at = beds.find((b) => b.street === 'Webster St').rows[4];
  const start = performance.now(); drawn.update({ x: at.x, z: at.z }); const ms = performance.now() - start;
  const meshes = []; drawn.root.traverse((o) => { if (o.isMesh && o.visible) meshes.push(o); });
  assert.ok(meshes.length >= 2 && meshes.length <= 3); assert.ok(drawn.info().plants > 50); assert.ok(ms < 60, String(ms));
});
