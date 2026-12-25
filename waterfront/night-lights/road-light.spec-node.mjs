import assert from 'node:assert/strict';
import test from 'node:test';
import { ShaderLib } from 'three';
import { createCityMaterials } from '../city/surface.js';
import { cellKey } from './plan.mjs';

test('street light follows road surfaces and stays still across cell and camera boundaries', t => {
  const city = createCityMaterials();
  t.after(city.dispose);
  const { roadLight, shared } = city;
  let uniforms;
  for (const m of [shared.road, shared.roadUv]) {
    const shader = { ...ShaderLib.standard, uniforms: {} };
    m.onBeforeCompile(shader);
    assert.match(shader.fragmentShader, /streetLampMap, \(vFcWorld.xz - streetOrigin\)/);
    if (uniforms) assert.equal(shader.uniforms.streetLampMap.value, uniforms.streetLampMap.value);
    uniforms = shader.uniforms;
  }
  const map = uniforms.streetLampMap.value;
  const { data, width, height } = map.image;
  const origin = uniforms.streetOrigin.value;
  const sample = (x, z) => data[(z - origin.y) * width + x - origin.x];
  assert.equal(data.byteLength, 65536);
  assert.equal(width, height);
  const lamp = { x: -397.1, z: -15.5, nx: 1, nz: 0 };
  roadLight.setLamps(new Map([[cellKey(lamp.x, lamp.z), [lamp]]]));
  const version = map.version;
  roadLight.update({ x: -404, z: -17 }, 0);
  assert.equal(map.version, version);
  roadLight.update({ x: -404, z: -17 }, .9);
  const values = Array.from({ length: 15 }, (_, i) => sample(-401 + i, -16));
  assert.ok(values[0] > 180 && data.every(v => v <= 255) && values[5] > 0 && values[14] === 0);
  assert.ok(values.every((n, i) => i === 0 || n <= values[i - 1]));
  roadLight.update({ x: -402, z: -17 }, .55);
  assert.equal(map.version, version + 1);
  assert.equal(uniforms.streetLevel.value, .55);
  roadLight.update({ x: -395, z: 8 }, .55);
  assert.equal(map.version, version + 2);
  assert.deepEqual(values.map((_, i) => sample(-401 + i, -16)), values);
  roadLight.update({ x: 652, z: -900 }, 1);
  assert.ok(data.every(value => value === 0), 'no old illumination after a jump');
});

test('freeway decks retain the ambient wash without sampling lights from streets below', t => {
  const city = createCityMaterials();
  t.after(city.dispose);
  const { roadLight, shared } = city;
  const deck = { ...ShaderLib.standard, uniforms: {} };
  shared.freewayUv.onBeforeCompile(deck);
  assert.doesNotMatch(deck.fragmentShader, /streetLampMap|streetOrigin/);
  assert.equal(deck.uniforms.streetLampMap, undefined);
  assert.match(deck.fragmentShader, /float pool = 0\.;/);
  assert.match(deck.fragmentShader, /streetLevel \* closeUp \* \(\.38 \+ pool\)/);
  roadLight.setLamps(new Map());
  roadLight.update({ x: 0, z: 0 }, .8);
  assert.equal(deck.uniforms.streetLevel.value, .8);
  assert.notEqual(shared.freewayUv.customProgramCacheKey(), shared.roadUv.customProgramCacheKey());
});

test('the road and the paint on it take the same light from the headlamps', async t => {
  const { wearPaint } = await import('../city-surfaces/road-paint.js');
  const { MeshStandardMaterial } = await import('three');
  const { headPools } = await import('./head-pools.mjs');
  const city = createCityMaterials();
  t.after(city.dispose);
  for (const [material, world] of [[city.shared.roadUv, 'vFcWorld'], [wearPaint(new MeshStandardMaterial()), 'vPaintWorld']]) {
    const shader = { ...ShaderLib.standard, uniforms: {} };
    material.onBeforeCompile(shader);
    assert.equal(shader.fragmentShader.split(`* headPool(${world})`).length, 2);
    assert.doesNotMatch(shader.fragmentShader, /[^\s].*#define/, 'a preprocessor line starts on its own line');
    assert.equal(shader.uniforms.headAt.value, headPools.at);
    assert.equal(shader.uniforms.headCount, headPools.count);
  }
});
