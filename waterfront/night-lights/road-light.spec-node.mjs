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
  assert.ok(values[0] > 180 && values[5] > 0 && values[14] === 0);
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
  assert.match(deck.fragmentShader, /streetLevel \* closeUp \* \(\.20 \+ pool\)/);
  roadLight.setLamps(new Map());
  roadLight.update({ x: 0, z: 0 }, .8);
  assert.equal(deck.uniforms.streetLevel.value, .8);
  assert.notEqual(shared.freewayUv.customProgramCacheKey(), shared.roadUv.customProgramCacheKey());
});

test('lane paint, the green lane and wear patches take the lamp light of the asphalt under them', async t => {
  const { MeshStandardMaterial, Texture, TextureLoader } = await import('three');
  const { wearPaint } = await import('../city-surfaces/road-paint.js');
  const { decalMaterial, greenLaneMaterial } = await import('../street-repairs/wear.mjs');
  const { ROAD_OVERLAY_LIGHT_KEY, lightRoadOverlay } = await import('./road-light.js');
  t.mock.method(TextureLoader.prototype, 'load', () => new Texture());
  const compile = m => { const shader = { ...ShaderLib.standard, uniforms: {} }; m.onBeforeCompile(shader, null); return shader; };
  // The overlays are made first, as in the game (street repairs and markings before the city's materials).
  const overlays = [
    [wearPaint(new MeshStandardMaterial({ name: 'fc:lane-paint', vertexColors: true }), { centred: true }), 'vPaintWorld'],
    [greenLaneMaterial(), 'vSrWorld'],
    [decalMaterial(), 'vSrWorld'],
  ];
  const before = overlays.map(([m]) => compile(m));
  assert.equal(before[0].uniforms.streetLampMap.value, null, 'no city yet: nothing to sample');
  assert.equal(before[0].uniforms.streetLevel.value, 0);

  const city = createCityMaterials();
  const road = compile(city.shared.roadUv);
  const term = source => source.slice(source.indexOf('if (streetLevel > 0.)')).split('}')[0].replace(/\s+/g, ' ');
  for (const [i, [material, world]] of overlays.entries()) {
    const shader = compile(material);
    assert.equal(shader.fragmentShader.split('uniform sampler2D streetLampMap').length, 2, `${material.name}: declared once`);
    assert.ok(shader.fragmentShader.includes(`texture2D(streetLampMap, (${world}.xz - streetOrigin) / 256.).r`), material.name);
    assert.ok(shader.vertexShader.includes(`varying vec3 ${world};`), `${material.name} carries its world position`);
    assert.equal(term(shader.fragmentShader), term(road.fragmentShader).replaceAll('vFcWorld', world), `${material.name}: the road's own light`);
    assert.ok(material.customProgramCacheKey().endsWith(ROAD_OVERLAY_LIGHT_KEY), material.name);
    assert.equal(shader.uniforms.streetLampMap.value, road.uniforms.streetLampMap.value, 'the live city map');
    assert.equal(shader.uniforms.streetLampMap, before[i].uniforms.streetLampMap, 'a shader compiled before the city follows it');
    lightRoadOverlay(shader, world);
    assert.equal(shader.fragmentShader.split('uniform sampler2D streetLampMap').length, 2, 'a second call adds nothing');
  }
  const { uniforms } = before[0];
  const lamp = { x: -397.1, z: -15.5, nx: 1, nz: 0 };
  city.roadLight.setLamps(new Map([[cellKey(lamp.x, lamp.z), [lamp]]]));
  city.roadLight.update({ x: -404, z: -17 }, .9);
  assert.equal(uniforms.streetLevel.value, .9);
  assert.deepEqual(uniforms.streetOrigin.value.toArray(), road.uniforms.streetOrigin.value.toArray());
  city.roadLight.update({ x: 652, z: -900 }, .55);
  assert.equal(uniforms.streetLevel.value, .55);
  assert.deepEqual(uniforms.streetOrigin.value.toArray(), road.uniforms.streetOrigin.value.toArray());

  // A second city takes the overlays over; the first one's late updates and disposal leave it alone.
  const next = createCityMaterials();
  t.after(next.dispose);
  const nextRoad = compile(next.shared.roadUv);
  assert.equal(uniforms.streetLampMap.value, nextRoad.uniforms.streetLampMap.value);
  next.roadLight.setLamps(new Map());
  next.roadLight.update({ x: 0, z: 0 }, .7);
  city.roadLight.update({ x: 100, z: 100 }, .2);
  assert.equal(uniforms.streetLevel.value, .7);
  city.dispose();
  assert.equal(uniforms.streetLampMap.value, nextRoad.uniforms.streetLampMap.value);
  assert.equal(uniforms.streetLevel.value, .7);
  next.roadLight.dispose();
  assert.equal(uniforms.streetLampMap.value, null, 'no map once its city is gone');
  assert.equal(uniforms.streetLevel.value, 0);
});

test('a lamp pool on the map fades to nothing without a step, a clipped top or an edge', t => {
  const city = createCityMaterials();
  t.after(city.dispose);
  const shader = { ...ShaderLib.standard, uniforms: {} };
  city.shared.roadUv.onBeforeCompile(shader);
  const { data, width } = shader.uniforms.streetLampMap.value.image;
  // Two lamps facing each other across a street and a third close by: the densest the Ferry Building has.
  const lamps = [{ x: 8, z: 0, nx: -1, nz: 0 }, { x: -8, z: 0, nx: 1, nz: 0 }, { x: 8, z: 14, nx: -1, nz: 0 }];
  city.roadLight.setLamps(new Map([[cellKey(0, 0), lamps]]));
  city.roadLight.update({ x: 0, z: 0 }, 1);
  let peak = 0, step = 0, lit = 0;
  for (let j = 0; j < width; j++) for (let i = 0; i < width; i++) {
    const v = data[j * width + i];
    peak = Math.max(peak, v);
    if (v) lit++;
    if (i) step = Math.max(step, Math.abs(v - data[j * width + i - 1]));
    if (j) step = Math.max(step, Math.abs(v - data[(j - 1) * width + i]));
    if (i === 0 || j === 0 || i === width - 1 || j === width - 1) assert.equal(v, 0, 'dark at the map edge');
  }
  assert.ok(lit > 800);
  assert.ok(step <= 48, `largest change across one metre: ${step} of 255`);
  assert.ok(peak >= 200 && peak < 255, `peak ${peak}: bright, not clipped flat`);
});
