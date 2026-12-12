import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { Mesh, MeshStandardMaterial, Texture } from 'three';
import { characterFor } from '../../src/render/crowd-humans.ts';
import { RIDER_FILES } from '../occupants/roster.mjs';
import { createWardrobe, dyeSlot } from './wardrobe.mjs';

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
  wardrobe.dispose();
  assert.equal(disposed, 1);
});
