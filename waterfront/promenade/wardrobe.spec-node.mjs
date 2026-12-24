import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { Mesh, MeshStandardMaterial, Texture } from 'three';
import { characterFor } from '../../src/render/crowd-humans.ts';
import { RIDER_FILES } from '../occupants/roster.mjs';
import { createWalkingLooks, createWardrobe, dyeSlot } from './wardrobe.mjs';

test('distant walkers avoid consecutive matching outfits even when bodies share a hoodie', () => {
  const { variants } = JSON.parse(readFileSync(new URL('../../public/models/humanoid-vat.json', import.meta.url)));
  const walk = createWalkingLooks(variants);
  const seen = new Map();
  for (let id = 0; id < 100; id++) {
    const { outfit, variant } = walk(id, (id % 3) / 3);
    assert.ok(!variant.child && variant.id !== 'runner' && variant.outfits.includes(outfit));
    assert.ok(id - (seen.get(outfit) ?? -100) >= 8);
    seen.set(outfit, id);
  }
  assert.equal(seen.size, 11);
});

test('every compacted rider starts with a body primitive, separate from the face and hair', () => {
  for (const file of RIDER_FILES) {
    const bytes = readFileSync(new URL('../../public/' + file, import.meta.url));
    const gltf = JSON.parse(bytes.subarray(20, 20 + bytes.readUInt32LE(12)).toString());
    const slots = gltf.meshes.flatMap(m => m.primitives.map(p => gltf.materials[p.material].name));
    assert.equal(slots[0], 'crowd_body', file);
    assert.ok(slots.length === 2 || slots.length === 3);
  }
});

test('copies of a body rotate colours without copying textures or changing the original', () => {
  const n = RIDER_FILES.length;
  const ids = Array.from({ length: n * 7 }, (_, i) => i);
  for (let model = 0; model < n; model++) {
    const slots = ids.filter(id => characterFor(id, n) === model).map(dyeSlot);
    assert.equal(new Set(slots).size, 7);
  }
  const wardrobe = createWardrobe();
  const original = new MeshStandardMaterial({ map: new Texture(), roughnessMap: new Texture() });
  function dress(id) {
    const body = new Mesh(undefined, original);
    body.userData.crowdCompact = true;
    wardrobe.dress(body, id);
    return body.material;
  }
  assert.equal(dress(ids.find(id => !dyeSlot(id))), original);
  const id = ids.find(i => dyeSlot(i));
  const cloth = dress(id);
  assert.notEqual(cloth, original);
  assert.equal(dress(id), cloth);
  assert.equal(cloth.map, original.map);
  let disposed = 0;
  cloth.addEventListener('dispose', () => disposed++);
  // A body that goes takes its picture along; its dyes are made again for the next copy.
  original.map.dispose();
  assert.notEqual(dress(id), cloth);
  assert.equal(disposed, 0, 'the last one would take its shader along');
  const again = dress(id);
  again.addEventListener('dispose', () => disposed++);
  wardrobe.dispose();
  assert.equal(disposed, 1);
});
