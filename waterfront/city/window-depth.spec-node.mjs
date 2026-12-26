import test from 'node:test';
import assert from 'node:assert/strict';
import { ShaderLib } from 'three';
import { createCityMaterials } from './surface.js';
import { REVEAL_M } from './window-depth.mjs';

function compile(material) {
  const shader = { ...ShaderLib.standard, uniforms: {} };
  material.onBeforeCompile(shader, null);
  return shader.fragmentShader;
}

test('panes sit back before the rooms, the sash and the glass are drawn, and only with street wear', t => {
  const aged = createCityMaterials(), plain = createCityMaterials({ streetWear: false });
  t.after(() => { aged.dispose(); plain.dispose(); });
  for (const name of ['building', 'buildingFlat']) {
    const src = compile(aged.shared[name]);
    const at = ['vec3 frameColor', 'vec3 wallView', 'float fcDeep', 'vec2 roomUv', 'vec2 paneEdge', 'glass, w * 0.94'].map(token => src.indexOf(token));
    assert.ok(at.every(i => i > 0), `${at}`);
    assert.deepEqual(at, [...at].sort((a, b) => a - b));
    assert.doesNotMatch(compile(plain.shared[name]), /fcDeep/);
  }
});

test('the openings are as deep as real ones: 3 to 9 inches', () => {
  for (const m of Object.values(REVEAL_M)) assert.ok(m >= 0.075 && m <= 0.23);
});
