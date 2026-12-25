import test from 'node:test';
import assert from 'node:assert/strict';
import { ShaderLib } from 'three';
import { createConcreteMaterial } from '../harbor-grade/concrete.js';
import { createCityMaterials } from './surface.js';
import { installSidewalkAge } from './street-age.mjs';

function compile(material) {
  const shader = { ...ShaderLib.standard, uniforms: {} };
  material.onBeforeCompile(shader, null);
  return shader;
}

test('walls and paved land age only when street wear is on, so phones keep the plain shaders', t => {
  const aged = createCityMaterials(), plain = createCityMaterials({ streetWear: false });
  t.after(() => { aged.dispose(); plain.dispose(); });
  for (const name of ['building', 'buildingFlat', 'ground']) {
    const on = compile(aged.shared[name]), off = compile(plain.shared[name]);
    assert.match(on.fragmentShader, /fcGrime|lotDirt/);
    assert.doesNotMatch(off.fragmentShader, /fcGrime|lotDirt/);
    assert.notEqual(aged.shared[name].customProgramCacheKey(), plain.shared[name].customProgramCacheKey());
    // No new texture or vertex data.
    assert.equal(on.vertexShader, off.vertexShader);
    assert.deepEqual(Object.keys(on.uniforms), Object.keys(off.uniforms));
  }
});

test('a wall gets its grime before the sills and frames, and glass stays clean', t => {
  const city = createCityMaterials();
  t.after(city.dispose);
  const src = compile(city.shared.building).fragmentShader;
  const at = ['float fcGrime', 'float fcAge', 'fcGrime += streak', 'vec3 frameColor', 'min( fcGrime, 0.7 )', '#include <roughnessmap_fragment>']
    .map(token => src.indexOf(token)).filter(i => i >= 0);
  assert.equal(at.length, 6);
  assert.deepEqual(at, [...at].sort((a, b) => a - b));
  assert.match(src, /fcGrime = min\( fcGrime, 0\.7 \) \* fcAge \* \( 1\.0 - fcWin \)/);
});

test('the sidewalk wears after its concrete is poured and before the brick covers it', () => {
  const stone = createConcreteMaterial({ name: 'street-sidewalk-finishes', brick: {}, concrete: {} });
  const key = stone.customProgramCacheKey();
  installSidewalkAge(stone);
  const src = compile(stone).fragmentShader;
  assert.notEqual(stone.customProgramCacheKey(), key);
  const pour = src.indexOf('hgHeight = hgC.a;'), wear = src.indexOf('float dirt = 0.0;'), brick = src.indexOf('vec3 paver=');
  assert.ok(pour > 0 && wear > pour && brick > wear);
});

test('half of the windows have a blind, drawn on the pane before its edges are shaded, and only with street wear', t => {
  const aged = createCityMaterials(), plain = createCityMaterials({ streetWear: false });
  t.after(() => { aged.dispose(); plain.dispose(); });
  const src = compile(aged.shared.building).fragmentShader;
  const blind = src.indexOf('float down = who > 0.5'), edge = src.indexOf('vec2 paneEdge'), part = src.indexOf('float partM');
  assert.ok(blind > 0 && edge > blind && part > edge);
  assert.doesNotMatch(compile(plain.shared.building).fragmentShader, /float partM|float down = who/);
});
