import test from 'node:test';
import assert from 'node:assert/strict';
import { ShaderLib } from 'three';
import { createKitMaterials } from './kit-material.js';
import { matte } from './looks/even-light.mjs';

const text = (material) => { const shader = { uniforms: {}, vertexShader: ShaderLib.standard.vertexShader, fragmentShader: ShaderLib.standard.fragmentShader }; material.onBeforeCompile(shader, null); return shader.fragmentShader; };
const count = (t, what) => t.split(what).length - 1;

test('a leaf reads one picture and has no bumps; other things keep both', () => {
  const kit = createKitMaterials({}), leaf = text(kit.leaf), solid = text(kit.solid);
  assert.equal(count(leaf, 'textureGrad('), 0); assert.equal(count(leaf, 'textureLod(fc'), 2); assert.equal(count(solid, 'textureGrad('), 3);
  for (const t of [leaf, solid]) { assert.equal(count(t, '{'), count(t, '}')); assert.equal(count(t, '('), count(t, ')')); }
});

test('a matte leaf leaves out the glint of the sun', () => {
  const full = text(createKitMaterials({}).leaf), plain = text(matte(createKitMaterials({}).leaf));
  assert.equal(count(full, 'RE_Direct_Physical( directLight'), 1); assert.equal(count(plain, 'RE_Direct_Physical( directLight'), 0);
});
