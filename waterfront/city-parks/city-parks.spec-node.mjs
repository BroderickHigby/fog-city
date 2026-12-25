// The city parks: the baked plans, the trees, the shapes and the lawns' blades, without a browser.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import * as T from 'three';
import data from './plans.json' with { type: 'json' };
import trees from './trees.json' with { type: 'json' };
import { NEAR, nearTrees } from './near-trees.mjs';
import { decodePng } from '../../scripts/qa/waterfront/postcards/png.mjs';
import { along, treads, planGround, parkSteps } from './build.js';
import { cityGrass, parkTufts } from '../landscape/park-turf.mjs';
import { planCover } from './cover.mjs';
import { mownTone } from '../landscape/mown-lawn.mjs';
import { shrubsOf, CELL } from './shrubs.js';
import { HUTS, lowHuts, wallColliders } from './site.mjs';

const planFile = (id) => new URL(`./plans/${id}.png`, import.meta.url);
const slope = (x, z) => 60 + x * 0.05 - z * 0.2;
const inPlan = (p, x, z, m = 0) => x >= p.x0 - m && x <= p.x1 + m && z >= p.z0 - m && z <= p.z1 + m;

test('each park has its plan, small, with paths in it', () => {
  assert.equal(data.plans.length, 17);
  for (const p of data.plans) {
    const image = decodePng(readFileSync(planFile(p.id)));
    assert.equal(image.width, (p.x1 - p.x0) / data.cell, p.id);
    assert.equal(image.height, (p.z1 - p.z0) / data.cell, p.id);
    assert.ok(statSync(planFile(p.id)).size < 90_000, p.id);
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

test('shrubs grow in the beds and beside the walls, and clear of paths, courts and stairs', () => {
  for (const id of ['alta-plaza', 'buena-vista', 'george-sterling']) {
    const plan = data.plans.find((p) => p.id === id), image = decodePng(readFileSync(planFile(id))), list = shrubsOf(plan, image.data, image.width, data.cell), squares = {};
    assert.ok(list.length > 150, `${id}: ${list.length} shrubs`);
    for (const [x, z, h] of list) {
      const o = (Math.floor((z - plan.z0) / data.cell) * image.width + Math.floor((x - plan.x0) / data.cell)) * 4;
      assert.ok(image.data[o] <= 112 && image.data[o + 2] <= 150 && h > 0.4 && h < 1.6);
      const k = Math.floor(x / CELL) + ',' + Math.floor(z / CELL); squares[k] = (squares[k] ?? 0) + 1;
    }
    assert.ok(Math.max(...Object.values(squares)) < 200, 'no square asks for more than 42,000 triangles');
  }
});

test('Buena Vista is woods: crowns hide more than half of the planted hill from above, and none in the clearing on top', () => {
  const plan = data.plans.find((p) => p.id === 'buena-vista'), own = trees.rows.filter((r) => inPlan(plan, r[1], r[2]));
  // Crowns overlap, so count the ground under them. A conifer keeps the width of its model: under half its height.
  const step = 4, covered = new Set();
  for (const [, x, z, form, height, width] of own) {
    const r = (form === 3 ? height * 0.45 : width) / 2;
    for (let i = Math.ceil((x - r) / step); i * step <= x + r; i++) for (let k = Math.ceil((z - r) / step); k * step <= z + r; k++)
      if (Math.hypot(i * step - x, k * step - z) < r) covered.add(i + ',' + k);
  }
  const crown = covered.size * step * step;
  assert.ok(crown > plan.bedM2 * 0.6, `${crown} m2 under crowns, of ${plan.bedM2}`);
  assert.ok(own.every((r) => Math.hypot(r[1] + 4214, r[2] - 3079) > 28));
  assert.ok(new Set(own.map((r) => r[3])).size >= 3);
});

test('park walls stop a car, the stairs through them stay open, and a small house is one storey', () => {
  const solids = wallColliders(slope), ids = new Set(solids.map((s) => s.id));
  assert.equal(ids.size, solids.length);
  for (const s of solids) {
    assert.ok(s.topY > s.baseY + 0.6 && s.footprint.flat().every(Number.isFinite), s.id);
    const mid = [0, 1].map((k) => s.footprint.reduce((t, p) => t + p[k], 0) / 4);
    assert.ok(s.topY > slope(...mid) + 0.55, 'higher than a car can climb');
  }
  for (const plan of data.plans) for (const { line } of plan.stairs) {
    const [a, b] = [line[0], line.at(-1)];
    for (let t = 0; t <= 1; t += 0.02) {
      const x = a[0] + (b[0] - a[0]) * t, z = a[1] + (b[1] - a[1]) * t;
      for (const s of solids) if (s.id.startsWith('park-wall-' + plan.id)) {
        const [p, q] = [s.footprint[0], s.footprint[1]], l = Math.hypot(q[0] - p[0], q[1] - p[1]), u = [(q[0] - p[0]) / l, (q[1] - p[1]) / l];
        const along_ = (x - p[0]) * u[0] + (z - p[1]) * u[1], across = Math.abs((x - p[0]) * -u[1] + (z - p[1]) * u[0]);
        assert.ok(along_ < -0.3 || along_ > l + 0.3 || across > 0.45, `${s.id} stands in a stair of ${plan.name}`);
      }
    }
  }
  const tile = lowHuts({ buildings: HUTS.map((h) => ({ id: h.id, baseY: 10, topY: 30 })).concat({ id: 'other', baseY: 0, topY: 9 }) });
  assert.ok(tile.buildings.every((b) => b.topY - b.baseY < 10 || HUTS.find((h) => h.id === b.id).kind === 'column'));
});

test('Precita, Jackson and India Basin: a lawn, paths and trees on each, and two earth infields without grass at Jackson', () => {
  for (const id of ['precita', 'jackson-playground', 'india-basin']) {
    const plan = data.plans.find((p) => p.id === id), image = decodePng(readFileSync(planFile(id))), own = trees.rows.filter((r) => inPlan(plan, r[1], r[2]));
    let mown = 0;
    for (let i = 0; i < image.data.length; i += 4) if (image.data[i] < 112 && image.data[i + 1] < 90 && image.data[i + 2] > 80 && image.data[i + 2] < 115) mown++;
    assert.ok(plan.lawnM2 + mown * data.cell ** 2 > 6500, `${id}: ${plan.lawnM2} + ${mown * data.cell ** 2} m2 of lawn`);
    assert.ok(own.length >= 25 && plan.lamps.length >= 4 && plan.benches.length >= 4, `${id}: ${own.length} trees, ${plan.lamps.length} lamps, ${plan.benches.length} benches`);
  }
  const plan = data.plans.find((p) => p.id === 'jackson-playground'), image = decodePng(readFileSync(planFile(plan.id))), at = planCover(plan, image.data, image.width, data.cell)([plan.x0, plan.z0, plan.x1, plan.z1]);
  let earth = 0;
  for (let k = 0; k < image.height; k++) for (let i = 0; i < image.width; i++) {
    const o = (k * image.width + i) * 4;
    if (image.data[o] < 112 && image.data[o + 1] < 40 && image.data[o + 2] > 130 && image.data[o + 2] < 150) { earth++; assert.equal(at(plan.x0 + (i + 0.5) * data.cell, plan.z0 + (k + 0.5) * data.cell), null, 'no grass on an infield'); }
  }
  assert.ok(earth * data.cell ** 2 > 900, `${earth * data.cell ** 2} m2 of earth`);
  assert.ok(plan.courts.length >= 1 && plan.play);
});

test('Union Square: stone from edge to edge round the lawns of the survey, a tall column in the middle, palms at its sides', () => {
  const plan = data.plans.find((p) => p.id === 'union-square'), image = decodePng(readFileSync(planFile(plan.id)));
  const lawns = JSON.parse(readFileSync(new URL('../../public/tiles/sf/street-grass.json', import.meta.url))).grass
    .map((l) => l.rings[0]).map((r) => (Array.isArray(r[0]) ? r : r.flatMap((v, i) => (i % 2 ? [] : [[v, r[i + 1]]]))));
  const at = (x, z) => (Math.floor((z - plan.z0) / data.cell) * image.width + Math.floor((x - plan.x0) / data.cell)) * 4;
  assert.ok(plan.granite && plan.pathM2 > 0.5 * (plan.pathM2 + plan.lawnM2 + plan.bedM2));
  // The middle of each larger lawn of the survey is still grass: no paving and no bed over it.
  let kept = 0;
  for (const r of lawns) {
    const x = (Math.min(...r.map((p) => p[0])) + Math.max(...r.map((p) => p[0]))) / 2, z = (Math.min(...r.map((p) => p[1])) + Math.max(...r.map((p) => p[1]))) / 2;
    const wide = Math.max(...r.map((p) => p[0])) - Math.min(...r.map((p) => p[0]));
    if (wide < 5 || !inPlan(plan, x, z, -8)) continue;
    assert.ok(image.data[at(x, z)] < 128, `${x}, ${z}`); kept++;
  }
  assert.ok(kept >= 18, `${kept} lawns`);
  const [column] = plan.huts.filter((h) => h.kind === 'column'), cx = (column.ring[0][0] + column.ring[2][0]) / 2, cz = (column.ring[0][1] + column.ring[2][1]) / 2;
  assert.ok(column.high > 27.4 && column.high < 30.5 && Math.hypot(cx - (plan.x0 + plan.x1) / 2, cz - (plan.z0 + plan.z1) / 2) < 8);
  const palms = trees.rows.filter((r) => inPlan(plan, r[1], r[2]));
  assert.ok(palms.length >= 12 && palms.every((r) => trees.forms[r[3] - 1] === 'palm' && Math.hypot(r[1] - cx, r[2] - cz) > 25));
  const group = new T.Group(), material = new T.MeshStandardMaterial(), materials = new Proxy({}, { get: () => material }), ground = () => 24;
  for (const _ of parkSteps(group, plan, ground, materials)) ;
  let triangles = 0, top = 0;
  group.traverse((o) => { if (o.isMesh) { const p = o.geometry.getAttribute('position'); triangles += p.count / 3; o.geometry.computeBoundingBox(); top = Math.max(top, o.geometry.boundingBox.max.y); assert.ok(p.array.every(Number.isFinite)); } });
  assert.ok(triangles < 60_000 && group.children.length <= 9, `${triangles} triangles, ${group.children.length} draws`);
  assert.ok(top - 24 > 27.4 && top - 24 < 30.5, `the figure's hand is ${top - 24} m up`);
});

test('the first script has the trees of the start area, made from today\'s list', () => {
  const near = JSON.parse(readFileSync(NEAR, 'utf8'));
  assert.deepEqual(near, nearTrees(), 'run: node waterfront/city-parks/near-trees.mjs');
  assert.ok(near.rows.length > 200 && near.rows.length < trees.rows.length / 4);
});
