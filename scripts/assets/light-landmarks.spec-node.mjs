// The light versions of landmarks that are made from the full model (light-landmarks.mjs): as the first view of a start needs them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { LIGHT, upToDate } from './light-landmarks.mjs';
import { LIGHT_LANDMARKS } from '../../waterfront/city/landmarks.js';

const model = (name) => {
  const bytes = readFileSync(fileURLToPath(new URL(`../../public/models/${name}.glb`, import.meta.url)));
  const json = JSON.parse(bytes.subarray(20, 20 + bytes.readUInt32LE(12)).toString()), box = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
  let triangles = 0;
  for (const mesh of json.meshes) for (const part of mesh.primitives) {
    const { min, max } = json.accessors[part.attributes.POSITION];
    for (const a of [0, 1, 2]) { box[a] = Math.min(box[a], min[a]); box[a + 3] = Math.max(box[a + 3], max[a]); }
    triangles += json.accessors[part.indices].count / 3;
  }
  return { bytes: bytes.byteLength, json, box, triangles };
};

for (const id of Object.keys(LIGHT)) test(`the light version of ${id} is made from the model as it is, stands in the same place and is small`, async () => {
  assert.ok(await upToDate(id), 'run node scripts/assets/light-landmarks.mjs');
  assert.ok(Object.values(LIGHT_LANDMARKS).includes(`models/${id}_far.glb`), 'the start knows it');
  const full = model(id), light = model(id + '_far');
  light.box.forEach((v, i) => assert.ok(Math.abs(v - full.box[i]) < 3, `side ${i}: ${v} for ${full.box[i]}`));
  assert.ok(light.triangles < full.triangles / 5 && light.triangles <= 4000, `${light.triangles} triangles of ${full.triangles}`);
  assert.ok(light.bytes < full.bytes / 15, `${light.bytes} bytes of ${full.bytes}`);
  for (const m of light.json.materials) assert.ok(!m.normalTexture && !m.pbrMetallicRoughness?.metallicRoughnessTexture, `${m.name}: color pictures only`);
});

for (const id of Object.keys(LIGHT)) test(`other settings make the light version of ${id} anew`, async () => {
  for (const other of [{ drop: /rail/ }, { thin: .4 }, { error: .4 }, { picture: 64 }]) assert.equal(await upToDate(id, { ...LIGHT[id], ...other }), false, Object.keys(other)[0]);
});

test('the public site has every light version', () => {
  const listed = new Set(readFileSync(new URL('../../waterfront/public-assets.txt', import.meta.url), 'utf8').split('\n'));
  assert.deepEqual(Object.values(LIGHT_LANDMARKS).filter((light) => !listed.has(light)), []);
});
