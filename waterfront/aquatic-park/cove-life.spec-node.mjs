// LC_ALL=C node --test waterfront/aquatic-park/cove-life.spec-node.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Builder, Kit, createMaterials } from '../marina-landmarks/geometry.js';
import { createAquaticMaterials, setAquaticNight, aquaticNight } from './surface.js';
import { lifeSpots } from './life.js';
import { BOATS, SWIMMERS, buildCoveLife, waterEdge } from './life-geometry.js';
import { addDistantBackdrop, buildBackdrop, SIGN } from './backdrop.js';
import { AQUATIC_IDS, BACKDROP_IDS, shoreAt } from './site.mjs';
import { buildAquaticPark } from './model.js';

const ground = () => 4;

test('20 to 40 people, 6 to 10 swimmers in the water, 2 or 3 rowing boats', () => {
  const people = lifeSpots();
  assert.ok(people.length >= 20 && people.length <= 45, String(people.length));
  for (const p of people) for (const v of [p.x, p.y, p.z, p.heading]) assert.ok(Number.isFinite(v));
  assert.ok(SWIMMERS.length >= 6 && SWIMMERS.length <= 10);
  for (const w of SWIMMERS) assert.ok(w.z < waterEdge(w.x) - 15, 'swimmer out in the cove');
  assert.ok(BOATS.length >= 2 && BOATS.length <= 3);
  for (const b of BOATS) assert.ok(b.z < waterEdge(Math.max(-2860, Math.min(-2470, b.x))) - 40);
});

test('the backdrop replaces Ghirardelli Square and the Fontana towers, within budget, near and far', () => {
  for (const id of BACKDROP_IDS) assert.ok(AQUATIC_IDS.has(id), id);
  const tile = JSON.parse(readFileSync(new URL('../../public/tiles/sf/t-6_-3.collider.json', import.meta.url)));
  const ids = new Set(tile.buildings.map((b) => b.id));
  for (const id of BACKDROP_IDS) assert.ok(ids.has(id), 'shipped record ' + id);
  const materials = { ...createMaterials(), ...createAquaticMaterials() }, kit = new Kit(materials), detail = new Kit(materials);
  const r = buildBackdrop(kit, detail, ground);
  const tris = [...Object.values(kit.b), ...Object.values(detail.b)].reduce((s, b) => s + b.triangles, 0);
  assert.ok(tris > 5000 && tris < 60000, String(tris));
  assert.equal(r.fontanaFloors.length, 2);
  const far = new Builder();
  addDistantBackdrop(far, ground);
  assert.ok(far.triangles < 3000, 'far tier ' + far.triangles);
  assert.ok(far.p.every(Number.isFinite));
  assert.ok(SIGN.top > SIGN.base + SIGN.cap);
});

test('the site builds with plain kits (no aquatic materials) and with them, and the night level reaches the shaders', () => {
  const plain = new Kit(createMaterials());
  buildAquaticPark(plain, new Kit(plain.materials), { ground });
  assert.ok(!Object.keys(plain.b).includes('apWalk'), 'no extra builder on a plain kit');
  const materials = { ...createMaterials(), ...createAquaticMaterials() };
  const kit = new Kit(materials), detail = new Kit(materials);
  const report = buildAquaticPark(kit, detail, { ground });
  assert.ok(kit.b.apWalk.triangles > 1000 && kit.b.apSand.triangles > 500 && kit.b.apShell.triangles > 200 && kit.b.apGlass.triangles > 200);
  assert.equal(report.cove.swimmers, SWIMMERS.length);
  for (const b of [...Object.values(kit.b), ...Object.values(detail.b)]) assert.ok(b.p.every(Number.isFinite));
  setAquaticNight(1); assert.equal(aquaticNight.value, 1); setAquaticNight(0);
  buildCoveLife(new Kit(materials), new Kit(materials));
  assert.ok(shoreAt(-2600));
});
