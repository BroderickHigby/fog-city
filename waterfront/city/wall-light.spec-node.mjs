// node --test waterfront/city/wall-light.spec-node.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import { createCityMaterials } from './surface.js';
import { DEPTHS, bindWallSky } from './wall-light.mjs';
import { createSkyUniforms } from '../art/sky.js';

const compile = (material) => {
  const shader = { uniforms: {}, vertexShader: T.ShaderLib.standard.vertexShader, fragmentShader: T.ShaderLib.standard.fragmentShader };
  material.onBeforeCompile(shader, null);
  return shader;
};

test('the walls get deep windows, the live sky and shade only when asked', () => {
  const lit = createCityMaterials({ wallLight: true }), plain = createCityMaterials();
  for (const name of ['building', 'buildingFlat']) {
    const a = compile(lit.shared[name]), b = compile(plain.shared[name]);
    for (const part of ['fcJambN', 'fcSkyBase', 'directDiffuse *= fcSunIn', 'indirectDiffuse *= fcFillIn']) {
      assert.ok(a.fragmentShader.includes(part), `${name}: ${part}`);
      assert.ok(!b.fragmentShader.includes(part), `${name} plain: ${part}`);
    }
    assert.notEqual(lit.shared[name].customProgramCacheKey(), plain.shared[name].customProgramCacheKey());
    // no new picture: phones and desktops have a limit of 16 a shader
    assert.equal((a.fragmentShader.match(/uniform[^;]*sampler/g) ?? []).length, (b.fragmentShader.match(/uniform[^;]*sampler/g) ?? []).length);
  }
  assert.ok(!compile(lit.shared.ground).fragmentShader.includes('fcJambN'));
  lit.dispose(); plain.dispose();
});

test('the sky is shared with the dome, so a weather change needs no second write', () => {
  const lit = createCityMaterials({ wallLight: true }), shader = compile(lit.shared.building);
  assert.equal(bindWallSky(null), false);
  assert.equal(shader.uniforms.uWallSky.value, 0); // the fixed blue stays until there is a sky
  const sky = createSkyUniforms(null);
  assert.equal(bindWallSky(sky), true);
  sky.uZenith.value.set(0.1, 0.2, 0.3);
  assert.equal(shader.uniforms.uZenith.value.y, 0.2);
  assert.equal(shader.uniforms.uWallSky.value, 1);
  lit.dispose();
});

test('masonry walls are thicker than houses and curtain walls', () => {
  const [stone, deco, brick, home, modern, unknown] = DEPTHS;
  assert.ok(stone >= deco && deco >= brick && brick > unknown && unknown > home && home >= modern && modern > 0);
});
