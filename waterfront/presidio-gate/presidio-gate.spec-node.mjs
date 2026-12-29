// The Presidio's Lombard Gate (issue #725): placed on the real corner, clear of the roads and buildings, solid to
// the car, standing on the ground, and cheap.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { prepareWorld } from '../world.mjs';
import { meshGroundHeight } from '../../src/sim/world.ts';
import data from './gate.json' with { type: 'json' };
import { buildGate, gateFootprints } from './build.mjs';
import { gatePoint, PIERS, WALLS, CANNONS, ORIGIN, WAKE_M, OUT_HEADING, wallSteps } from './site.mjs';
import { createGate } from './index.js';

const root = new URL('../../public/tiles/sf/', import.meta.url);
const tile = (n) => fs.readFileSync(new URL(n, root)), file = (n) => JSON.parse(tile(n + '.json'));
const { roads, world } = prepareWorld(tile('world.colliders.bin'), file('roads'), file('boundary'));
const segDist = (x, z, a, b) => { const dx = b[0] - a[0], dz = b[1] - a[1], L = dx * dx + dz * dz, t = L ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / L)) : 0; return Math.hypot(x - a[0] - t * dx, z - a[1] - t * dz); };
const nearRoads = roads.edges.filter((e) => e.points.some(([x, z]) => Math.hypot(x - ORIGIN[0], z - ORIGIN[1]) < 200));
const roadGap = (x, z) => Math.min(...nearRoads.flatMap((e) => e.points.slice(1).map((b, i) => segDist(x, z, e.points[i], b) - e.widthM / 2)));
const inPoly = (x, z, p) => { let c = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) { const [xi, zi] = p[i], [xj, zj] = p[j]; if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) c = !c; } return c; };
const solids = world.tiles.flatMap((t) => t.buildings);
const tileBuildings = solids.filter((b) => !b.id.startsWith('presidio-lombard-gate:') && b.footprint.some(([x, z]) => Math.hypot(x - ORIGIN[0], z - ORIGIN[1]) < 120));
const furniture = file('street-furniture');
const furnitureNear = JSON.stringify(furniture).length && Object.values(furniture).flat().filter((f) => f && typeof f.x === 'number' && Math.hypot(f.x - ORIGIN[0], f.z - ORIGIN[1]) < 40);

test('the gate stands at Lombard and Lyon: four piers, two walls, two cannons, facing the city', () => {
  assert.equal(PIERS.length, 4); assert.equal(WALLS.length, 2); assert.equal(CANNONS.length, 2);
  const lombard = roads.edges.find((e) => e.id === 'c19486000');
  assert.equal(lombard.name, 'Lombard St');
  const lyon = roads.edges.filter((e) => e.name === 'Lyon St');
  const d = Math.min(...lyon.flatMap((e) => e.points.slice(1).map((b, i) => segDist(...ORIGIN, e.points[i], b))));
  assert.ok(d > 8 && d < 22, `gate line ${d.toFixed(1)} m from Lyon St's centre`);
  // the outward face looks east, toward Lyon St and the city
  assert.ok(Math.sin(OUT_HEADING) > 0.9, `outward heading ${OUT_HEADING.toFixed(2)}`);
});

test('every piece stands off the roadway and outside buildings and street furniture', () => {
  const pieces = gateFootprints(data.ground);
  assert.equal(pieces.length, 4 + WALLS.reduce((n, w) => n + wallSteps(w).length, 0) + 2);
  for (const p of pieces) for (const [x, z] of p.footprint) {
    assert.ok(roadGap(x, z) > 0.05, `${p.id} corner ${roadGap(x, z).toFixed(2)} m from a carriageway`);
    for (const b of tileBuildings) assert.ok(!inPoly(x, z, b.footprint), `${p.id} inside ${b.id}`);
  }
  for (const f of furnitureNear) for (const p of pieces) {
    const [cx, cz] = p.footprint.reduce(([a, b], [x, z]) => [a + x / 4, b + z / 4], [0, 0]);
    const reach = Math.max(...p.footprint.map(([x, z]) => Math.hypot(x - cx, z - cz)));
    assert.ok(Math.hypot(f.x - cx, f.z - cz) > reach + 0.5, `${p.id} on ${f.id}`);
  }
  // the roadway piers hug the kerbs: the cars pass between them on the whole width of Lombard St
  for (const p of PIERS.filter((q) => q.road)) assert.ok(Math.abs(p.u) - p.plinth < 6.0 && Math.abs(p.u) - p.plinth >= 5.7, p.id);
});

test('the car meets the gate: every piece is in the collision world', () => {
  const ids = new Set(solids.filter((b) => b.id.startsWith('presidio-lombard-gate:')).map((b) => b.id));
  for (const p of gateFootprints(data.ground)) assert.ok(ids.has('presidio-lombard-gate:' + p.id), p.id);
});

test('the gate stands on the ground: nothing floats, nothing is buried', () => {
  const at = (u, v) => meshGroundHeight(world, ...gatePoint(u, v));
  for (const p of PIERS) for (const su of [-1, 1]) for (const sv of [-1, 1]) {
    const g = at(p.u + su * p.plinth, sv * p.plinth), base = data.ground[p.id] - 0.3;
    assert.ok(base < g - 0.05 && data.ground[p.id] > g - 0.5, `${p.id}: base ${base.toFixed(2)} vs ground ${g.toFixed(2)}`);
  }
  for (const w of WALLS) wallSteps(w).forEach(([a, b], i) => {
    for (const u of [a, b]) { const g = at(u, 0), y = data.ground[w.id][i]; assert.ok(y - 0.35 < g && y + w.height > g + 0.5, `${w.id} step ${i}`); }
  });
  for (const c of CANNONS) assert.ok(Math.abs(at(c.u, c.v) - data.ground[c.id]) < 0.4, c.id);
  // and the baked heights are the pack's own (make-gate.mjs was run after the last pack)
  for (const p of PIERS) assert.ok(Math.abs(at(p.u, 0) - data.ground[p.id]) < 0.5, `${p.id}: run make-gate.mjs`);
});

test('the piers are 12-foot sandstone pillars with globe lamps; the cannons are bronze on wooden carriages', () => {
  const g = buildGate(data.ground);
  assert.equal(g.globes.length, 4);
  for (const p of PIERS.filter((q) => q.road)) assert.ok(p.top > 3.4 && p.top < 3.9, `${p.id} ${p.top} m`);
  for (const [, y] of g.globes) assert.ok(y > 18 + 3 && y < 18.8 + 4.6, `globe at ${y.toFixed(2)}`);
  const colours = new Set(); for (let i = 0; i < g.col.length; i += 9) colours.add(g.col.slice(i, i + 3).map((c) => c.toFixed(2)).join());
  for (const c of ['0.74,0.66,0.53', '0.42,0.33,0.17', '0.32,0.21,0.12', '0.72,0.10,0.10', '0.10,0.17,0.45']) assert.ok(colours.has(c), `colour ${c}`);
});

test('budget: nothing built at the Ferry Building, two draws and under 3,000 triangles near the gate', () => {
  const scene = { children: [], add(o) { this.children.push(o); } };
  const gate = createGate(scene);
  gate.update({ position: { x: 0, y: 30, z: 0 } });
  assert.equal(gate.info().built, false);
  assert.ok(Math.hypot(...ORIGIN) > WAKE_M);
  gate.update({ position: { x: ORIGIN[0] + 30, y: 22, z: ORIGIN[1] } });
  const info = gate.info();
  assert.ok(info.built && info.visible);
  let draws = 0; gate.root.traverse((o) => { if (o.isMesh) draws++; });
  assert.equal(draws, 2);
  assert.ok(info.triangles < 3000, `${info.triangles} triangles`);
});
