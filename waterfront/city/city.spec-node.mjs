// Focused regressions for the waterfront city adapter: node --test waterfront/city/city.spec-node.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createCityMaterials, ROAD_PAINT, weatherLook } from './surface.js';
import { conformField, conformGeometry, CONFORM_ZERO_M } from './terrain.js';
import { heightOnField } from '../../src/sim/world.ts';

const compile = (material) => {
  const shader = { uniforms: {}, vertexShader: THREE.ShaderLib.standard.vertexShader, fragmentShader: THREE.ShaderLib.standard.fragmentShader };
  material.onBeforeCompile(shader, null);
  return shader;
};

test('city roads lose the shared shader dashes and kerb strips but keep asphalt detail; fog stays scene-owned', () => {
  const fog = THREE.ShaderChunk.fog_fragment;
  const city = createCityMaterials();
  assert.equal(THREE.ShaderChunk.fog_fragment, fog, 'the game height fog must not leak into the atmosphere owner');
  for (const material of [city.shared.roadUv, city.shared.freewayUv]) {
    const { fragmentShader } = compile(material);
    for (const term of ROAD_PAINT) assert(!fragmentShader.includes(term), `paint term removed: ${term}`);
    assert(fragmentShader.includes('fcAsphalt') && fragmentShader.includes('fcWetAmt'), 'grain, cracks and wet sheen stay');
  }
  assert.equal(city.roadPaintRemoved(), true);
  city.dispose();
});

test('the route owner weather ids map to wet dusk, marine fog and a dry clear day', () => {
  assert.ok(weatherLook('dusk').wet > 0.6 && weatherLook('dusk').night > 0.8);
  assert.ok(weatherLook('fog').wet > weatherLook('clear').wet);
  assert.ok(weatherLook('clear').night < 0.1, 'no lit offices on a clear day');
});

test('route conform moves ground and road together, and leaves big mismatches alone', () => {
  const field = { x0: 0, z0: 0, nx: 3, nz: 3, cellSizeM: 10, heights: [2, 2, 2, 2, 2, 2, 2, 2, 2] };
  const near = conformField(field, (x) => (x < 15 ? 2.5 : 2 + CONFORM_ZERO_M + 3));
  assert(near);
  const deltaAt = (x, z) => heightOnField(near, x, z);
  assert.ok(Math.abs(deltaAt(0, 0) - 0.5) < 1e-6);
  assert.equal(deltaAt(20, 0), 0);
  // Tile glbs ship quantised positions (normalised int16 under a scaled node).
  const scale = new THREE.Matrix4().makeScale(32, 32, 32);
  const q = (v) => Math.round((v / 32) * 32767);
  const ground = new THREE.BufferGeometry();
  ground.setAttribute('position', new THREE.BufferAttribute(new Int16Array([0, 2, 0, 10, 2, 0, 20, 2, 0].map(q)), 3, true));
  conformGeometry(ground, scale, deltaAt);
  const groundY = (i) => new THREE.Vector3().fromBufferAttribute(ground.getAttribute('position'), i).applyMatrix4(scale).y;
  assert.ok(Math.abs(groundY(0) - 2.5) < 1e-3 && Math.abs(groundY(2) - 2) < 1e-3);
  // A road vertex between lattice points rides the same interpolated delta as the ground under it.
  const road = new THREE.BufferGeometry();
  road.setAttribute('position', new THREE.Float32BufferAttribute([13, 2.04, 2], 3));
  conformGeometry(road, new THREE.Matrix4(), deltaAt);
  const groundUnder = 2 + heightOnField(near, 13, 2);
  assert.ok(Math.abs(road.getAttribute('position').getY(0) - (groundUnder + 0.04)) < 1e-6, 'road keeps its lift above the moved ground');
  assert.equal(conformField(field, () => 2 + CONFORM_ZERO_M + 1), null);
  assert.equal(conformField(field, () => NaN), null);
});
