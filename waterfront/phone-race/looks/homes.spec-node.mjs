import test from 'node:test';
import assert from 'node:assert/strict';
import { ShaderLib } from 'three';
import { createSharedMaterials } from '../../../src/render/materials.ts';
import { dressHomes, patchHomes } from './homes.js';

test('the street doors find their places in the wall shader of the city', () => {
  const shared = createSharedMaterials(), key = shared.buildingFlat.customProgramCacheKey();
  dressHomes(shared);
  const shader = { uniforms: {}, vertexShader: ShaderLib.standard.vertexShader, fragmentShader: ShaderLib.standard.fragmentShader };
  shared.buildingFlat.onBeforeCompile(shader, null);
  for (const part of ['phPaint( diffuseColor.rgb, fcSeed )', 'floorMask = 0.;', 'vec3 flat_ = normal']) assert.ok(shader.fragmentShader.includes(part), part);
  assert.equal(shader.fragmentShader.split('phHouse > .5').length - 1, 3);
  assert.notEqual(shared.buildingFlat.customProgramCacheKey(), key);
  assert.throws(() => patchHomes('void main() {}'), /no place/);
});
