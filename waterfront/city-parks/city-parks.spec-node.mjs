// The city parks: the baked plans, the trees, the shapes and the lawns' blades, without a browser.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import * as T from 'three';
import data from './plans.json' with { type: 'json' };
import trees from './trees.json' with { type: 'json' };
import { decodePng } from '../../scripts/qa/waterfront/postcards/png.mjs';
import { along, treads, planGround, parkSteps } from './build.js';
import { cityGrass, parkTufts } from '../landscape/park-turf.mjs';
import { planCover } from './cover.mjs';
import { mownTone } from '../landscape/mown-lawn.mjs';

const planFile = (id) => new URL(`./plans/${id}.png`, import.meta.url);
const slope = (x, z) => 60 + x * 0.05 - z * 0.2;
const inPlan = (p, x, z, m = 0) => x >= p.x0 - m && x <= p.x1 + m && z >= p.z0 - m && z <= p.z1 + m;

test('each park has its plan, small, with paths in it', () => {
  assert.equal(data.plans.length, 11);
  for (const p of data.plans) {
    const image = decodePng(readFileSync(planFile(p.id)));
    assert.equal(image.width, (p.x1 - p.x0) / data.cell, p.id);
    assert.equal(image.height, (p.z1 - p.z0) / data.cell, p.id);
    assert.ok(statSync(planFile(p.id)).size < 80_000, p.id);
    let path = 0;
    for (let i = 0; i < image.data.length; i += 4) if (image.data[i] > 128) path++;
    assert.ok(path * data.cell ** 2 > 100, `${p.id}: ${path} path pixels`);
    for (const [x, z] of [...p.lamps, ...p.benches]) assert.ok(inPlan(p, x, z), p.id);
  }
});

test('no tree stands on a path or a court, and every tree has its own number', () => {
  assert.equal(new Set(trees.rows.map((r) => r[0])).size, trees.rows.length);
  const images = data.plans.map((p) => decodePng(readFileSync(planFile(p.id))));
  for (const [id, x, z, form, height, width] of trees.rows) {
    const i = data.plans.findIndex((p) => inPlan(p, x, z)), p = data.plans[i];
    assert.ok(p, `tree ${id} is in a park`);
    const at = (Math.floor((z - p.z0) / data.cell) * images[i].width + Math.floor((x - p.x0) / data.cell)) * 4;
    assert.ok(images[i].data[at] < 128, `tree ${id} is off the path`);
    assert.ok(images[i].data[at + 2] < 200, `tree ${id} is off the court`);
    assert.ok(trees.forms[form - 1] && height > 3 && height < 35 && width > 2 && width < 22);
  }
});

test('a stair climbs in level treads, one riser at a time, and never sinks into the slope', () => {
  const hill = (x, z) => 80 - z * 0.26, points = along([[0, 60], [0, 0]], 0.36), steps = treads(points, 5, hill);
  assert.ok(steps.length > 60);
  steps.forEach((t, i) => {
    if (i) assert.ok(Math.abs(t.y - steps[i - 1].y - 0.16) < 1e-6, 'one riser');
    for (let k = t.from; k <= t.to; k++) assert.ok(t.y >= hill(...points[k]) && t.y < hill(...points[k]) + 0.34);
  });
});

test('Alta Plaza and Lafayette: walls, stairs, courts and a playground in a few draws', () => {
  for (const id of ['alta-plaza', 'lafayette']) {
    const plan = data.plans.find((p) => p.id === id), group = new T.Group();
    assert.ok(plan.walls.length > 8 && plan.stairs.length >= 5 && plan.courts.length >= 2 && plan.play);
    const material = new T.MeshStandardMaterial(), materials = new Proxy({}, { get: () => material });
    for (const _ of parkSteps(group, plan, slope, materials)) ;
    let triangles = 0;
    group.traverse((o) => { if (o.isMesh) { triangles += o.geometry.getAttribute('position').count / 3; assert.ok(o.geometry.getAttribute('position').array.every(Number.isFinite)); } });
    assert.ok(group.children.length <= 7, `${group.children.length} draws`);
    assert.ok(triangles > 10_000 && triangles < 90_000, `${id}: ${triangles} triangles`);
  }
});

test('the drawn ground lies on the terrain and faces up', () => {
  const g = planGround(data.plans[0], slope), p = g.getAttribute('position'), n = g.getAttribute('normal');
  for (let i = 0; i < p.count; i++) { assert.ok(Math.abs(p.getY(i) - slope(p.getX(i), p.getZ(i)) - 0.04) < 1e-3); assert.ok(n.getY(i) > 0.9); }
});

test('the blades of a mapped lawn stand on it, in its color, and not in the parks that grow their own', () => {
  const lawnTest = (box) => (box[0] < 8 ? (x) => x < 3 : null), lawn = cityGrass({ lawnTest, except: [[-100, -100, -50, 100]] });
  assert.equal(lawn([16, 0, 24, 8]), null);
  assert.equal(lawn([-80, 0, -72, 8]), null);
  const tufts = parkTufts(lawn, 0, 0, () => 5);
  assert.ok(tufts.length > 0);
  for (let i = 0; i < tufts.length; i += 11) { assert.ok(tufts[i] < 3.0001); assert.ok(tufts[i + 8] < 0, 'marked as the drawn color'); assert.ok(tufts[i + 4] < 0.14); }
  for (let k = 0; k < 40; k++) { const [r, g, b] = mownTone(k * 91.3 - 3000, k * 57.1); assert.ok(g > r && r > b); }
});

test('ground cover stands in the beds, and none on a path, a court or a stair', () => {
  const plan = data.plans[1], image = decodePng(readFileSync(planFile(plan.id))), cover = planCover(plan, image.data, image.width, data.cell);
  assert.equal(cover([plan.x1 + 10, plan.z0, plan.x1 + 18, plan.z0 + 8]), null);
  const at = cover([plan.x0, plan.z0, plan.x1, plan.z1]);
  let beds = 0;
  for (let k = 0; k < image.height; k += 3) for (let i = 0; i < image.width; i += 3) {
    const o = (k * image.width + i) * 4, x = plan.x0 + (i + 0.5) * data.cell, z = plan.z0 + (k + 0.5) * data.cell, g = at(x, z);
    if (g) { assert.ok(image.data[o] <= 112 && image.data[o + 2] <= 150); assert.ok(g.high < 0.3 && g.color[1] > g.color[0]); beds++; }
  }
  assert.ok(beds > 1000);
  for (const { ring } of plan.courts) assert.equal(at((ring[0][0] + ring[2][0]) / 2, (ring[0][1] + ring[2][1]) / 2), null);
  for (const { line } of plan.stairs) assert.equal(at((line[0][0] + line[1][0]) / 2, (line[0][1] + line[1][1]) / 2), null);
});
