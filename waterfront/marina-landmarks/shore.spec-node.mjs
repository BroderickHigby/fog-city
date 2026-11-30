// node --test waterfront/marina-landmarks/shore.spec-node.mjs
// The Marina and Crissy Field shore buildings on the shipped SF world: each stands on the DataSF
// record it replaces, the false LiDAR "towers" are gone, every building has its real height, a
// sensible triangle cost and lit windows at night by the light_* convention, and the sites draw
// from 800 m in the air.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as T from 'three';
import { prepareWorld } from '../world.mjs';
import { meshGroundHeight } from '../../src/sim/world.ts';
import { lightIntensity, isLightMaterial } from '../../src/render/lights.ts';
import { Kit, createMaterials } from './geometry.js';
import {
  SHORE_BUILDINGS, SHORE_SITES, SHORE_REPLACES, SHORE_NIGHT, ST_FRANCIS, GOLDEN_GATE_YC, EAST_BEACH_RESTROOMS,
  CRISSY_CENTER, LITTLE_GREEN_RESTROOMS, PICNIC_BUILDING, MARINA_GREEN_RESTROOMS,
} from './shore-sites.mjs';
import * as shore from './shore.js';
import { createMarinaLandmarks, REPLACED_BUILDINGS, BUDGET } from './index.js';
import { UPPER_MASON_IDS } from './upper-fort-mason.js';

const read = (f) => fs.readFileSync(new URL('../../public/tiles/sf/' + f, import.meta.url));
const { world, roads } = prepareWorld(read('world.colliders.bin'), JSON.parse(read('roads.json')), JSON.parse(read('boundary.json')));
const ground = (x, z) => meshGroundHeight(world, x, z);
const records = new Map(world.tiles.flatMap((t) => (t.buildings ?? []).map((b) => [b.id, b])));
const near = (a, b, tol) => Math.hypot(a[0] - b[0], a[1] - b[1]) <= tol;

const BUILDERS = [
  [ST_FRANCIS, shore.buildStFrancis], [GOLDEN_GATE_YC, shore.buildGoldenGate], [EAST_BEACH_RESTROOMS, shore.buildEastBeachRestrooms],
  [CRISSY_CENTER, shore.buildCrissyCenter], [LITTLE_GREEN_RESTROOMS, shore.buildLittleGreenRestrooms],
  [PICNIC_BUILDING, shore.buildPicnicBuilding], [MARINA_GREEN_RESTROOMS, shore.buildMarinaGreenRestrooms],
];
function build(fn) {
  const materials = { ...createMaterials(), ...shore.createShoreMaterials() };
  const kit = new Kit(materials), detail = new Kit(materials);
  const report = fn(kit, detail, ground);
  const tris = (k) => Object.values(k.b).reduce((n, b) => n + b.triangles, 0);
  // The building's own top: walls, roofs and trim (masts and flags are in `metal` and near kits).
  let top = -Infinity;
  for (const key of ['matte', 'stucco']) { const p = kit.b[key].p; for (let i = 1; i < p.length; i += 3) top = Math.max(top, p[i]); }
  return { report, triangles: tris(kit) + tris(detail), main: tris(kit), top, kit, detail };
}

test('the replaced records are the shipped ones, each replaced once, two of them false towers', () => {
  const ids = Object.keys(SHORE_REPLACES);
  assert.equal(ids.length, 9);
  for (const id of ids) assert.ok(records.has(id), `missing ${id}`);
  assert.deepEqual(ids.filter((id) => id.endsWith('-tower')).sort(), ['201006.0000571-tower', '201006.0013330-tower']);
  assert.equal(new Set(REPLACED_BUILDINGS).size, REPLACED_BUILDINGS.length, 'a record is replaced twice');
  for (const id of ids) assert.ok(REPLACED_BUILDINGS.includes(id), `${id} not hidden`);
  // Not the records other Marina modules draw (the harbor office, the Scott Street shed, upper Fort Mason).
  for (const id of ['201006.0153126', '201006.0087366', ...UPPER_MASON_IDS]) assert.ok(!SHORE_REPLACES[id], id);
  for (const [site, s] of Object.entries(SHORE_SITES)) for (const b of s.buildings) assert.ok(SHORE_BUILDINGS.some((x) => x.id === b), `${site}: ${b}`);
});

test('each building stands on the footprint of the record it replaces', () => {
  for (const B of SHORE_BUILDINGS) {
    const rec = records.get(B.replaces[0]);
    const pts = [...(B.footprint ?? []), ...Object.values(B.corners ?? {})];
    assert.ok(pts.length >= 4, B.id);
    for (const p of pts) {
      const onVertex = rec.footprint.some((q) => near(p, q, 0.05));
      // The one averaged corner (the Little Marina Green restrooms' clipped north-east corner).
      const onEdge = rec.footprint.some((q, i) => { const r = rec.footprint[(i + 1) % rec.footprint.length]; return near(p, [(q[0] + r[0]) / 2, (q[1] + r[1]) / 2], 0.05); });
      assert.ok(onVertex || onEdge, `${B.id}: ${p} is not on ${rec.id}`);
    }
    // A "-tower" part stands inside its main footprint: it is the same building, not a second one.
    for (const id of B.replaces.filter((x) => x.endsWith('-tower'))) {
      const t = records.get(id), cx = t.footprint.reduce((s, p) => s + p[0], 0) / 4, cz = t.footprint.reduce((s, p) => s + p[1], 0) / 4;
      assert.ok(Math.hypot(cx - rec.footprint.reduce((s, p) => s + p[0], 0) / rec.footprint.length, cz - rec.footprint.reduce((s, p) => s + p[1], 0) / rec.footprint.length) < 20, id);
    }
  }
});

test('heights: the record heights where they are right, real heights where the tiles have a false tower', () => {
  for (const [B, fn] of BUILDERS) {
    const { report, top } = build(fn);
    const rec = records.get(B.replaces[0]);
    const tower = B.replaces.find((id) => id.endsWith('-tower'));
    if (B === ST_FRANCIS) {
      // Two storeys: the eaves at the record's median height, the clay ridges under 12 m above the
      // floor and the chimney caps a metre above them (the tiles' 15 m "tower" is gone).
      assert.ok(Math.abs(report.floor + B.eave - rec.topY) < 1, `eave ${report.floor + B.eave} vs ${rec.topY}`);
      assert.ok(B.ridge < 12 && top - report.floor < 13 && top - report.floor > 10, `top ${top - report.floor}`);
    } else {
      assert.ok(Math.abs(top - rec.topY) < 1.0, `${B.id}: top ${top.toFixed(2)} vs record ${rec.topY.toFixed(2)}`);
    }
    // The roof (ridge or parapet) stays well under the false tower; only a chimney cap may rise above it.
    if (tower) assert.ok(records.get(tower).topY - report.top > 3, `${B.id}: still as tall as the false tower`);
    assert.ok(report.floor > rec.baseY - 0.5 && report.floor < rec.baseY + 2, `${B.id}: floor ${report.floor} on base ${rec.baseY}`);
  }
  // The East Beach restrooms are one storey (the tiles drew 18.7 m).
  assert.ok(build(shore.buildEastBeachRestrooms).top - records.get('201006.0013330').baseY < 6.5);
});

test('every building costs 500 to 8,000 triangles and its geometry is finite', () => {
  for (const [B, fn] of BUILDERS) {
    const { triangles, kit, detail } = build(fn);
    assert.ok(triangles >= 500 && triangles <= 8000, `${B.id}: ${triangles} triangles`);
    for (const k of [kit, detail]) for (const [key, b] of Object.entries(k.b)) assert.ok(b.p.every(Number.isFinite), `${B.id}:${key}`);
  }
});

test('windows and lamps light at night through the light_* material and stay dark by day', () => {
  const materials = shore.createShoreMaterials();
  assert.ok(isLightMaterial(materials.lit.name) && materials.lit.name === shore.SHORE_LIGHT);
  assert.equal(shore.setShoreNight(materials, 0), 0);
  assert.equal(shore.setShoreNight(materials, 1), lightIntensity(shore.SHORE_LIGHT, 1));
  assert.ok(materials.lit.emissiveIntensity > 1);
  assert.ok(SHORE_NIGHT.night === 1 && SHORE_NIGHT.clear === 0 && SHORE_NIGHT.dusk > 0 && SHORE_NIGHT.dusk < 1);
  // Lit panes carry a warm vertex colour (the shader lights red-above-blue only); both kinds exist.
  const { kit } = build(shore.buildStFrancis);
  const c = kit.b.lit.c;
  let warm = 0, cool = 0;
  for (let i = 0; i < c.length; i += 3) (c[i] > c[i + 2] + 0.004 ? warm++ : cool++);
  assert.ok(warm > 100 && cool > 100, `warm ${warm}, cool ${cool}`);
});

test('the sites build in the Marina landmarks, hide their records, show from 800 m and dispose', async () => {
  const scene = new T.Scene();
  const marina = createMarinaLandmarks(scene, { world, roads, cars: false, sites: Object.keys(SHORE_SITES) });
  await marina.ready;
  assert.deepEqual([...marina.replacedBuildings].sort(), Object.keys(SHORE_REPLACES).sort());
  // From 800 m above the shore every shore site draws its buildings.
  const air = { x: -4180, z: -620 };
  marina.update(air);
  for (const id of Object.keys(SHORE_SITES)) {
    const s = marina.sites[id], d = Math.hypot(air.x - s.centre[0], air.z - s.centre[1]);
    if (d - s.radius < 800) assert.ok(s.main.visible, `${id} hidden at ${d.toFixed(0)} m`);
  }
  assert.ok(marina.sites['yacht-clubs'].main.visible && marina.sites['east-beach'].main.visible);
  // Far away nothing draws; at the clubs the detail draws.
  marina.update({ x: 4000, z: 4000 });
  assert.equal(marina.info().draws, 0);
  marina.update({ x: -4600, z: -1260 });
  assert.ok(marina.sites['yacht-clubs'].detail.visible && BUDGET.near >= 260);
  // Both club and both East Beach kits (main and detail) and the Marina Green restrooms' main kit.
  const info = marina.info();
  assert.ok(info.draws <= 20, `draws ${info.draws}`);
  marina.setWeather('dusk', 'night');
  assert.equal(marina.info().shoreLight, lightIntensity(shore.SHORE_LIGHT, 1));
  marina.setWeather('clear', 'clear');
  assert.equal(marina.info().shoreLight, 0);
  marina.setWeather('dusk');
  assert.ok(marina.info().shoreLight > 0);
  // No word marks: no textured mesh (lettering is a canvas texture) in any shore site.
  for (const id of Object.keys(SHORE_SITES)) marina.sites[id].main.traverse((o) => { if (o.isMesh) assert.ok(!o.material.map, `${id}: ${o.name} has a texture map`); });
  marina.dispose();
  assert.equal(scene.getObjectByName('waterfront-marina-landmarks'), undefined);
});
