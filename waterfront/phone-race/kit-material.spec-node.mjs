import test from 'node:test';
import assert from 'node:assert/strict';
import { ShaderLib } from 'three';
import { createKitMaterials, createStack, fillStack } from './kit-material.js';
import { skyText } from './leaf-light.mjs';
import { evenLight, matte } from './looks/even-light.mjs';

const text = (material) => { const shader = { uniforms: {}, vertexShader: ShaderLib.standard.vertexShader, fragmentShader: ShaderLib.standard.fragmentShader }; material.onBeforeCompile(shader, null); return shader.fragmentShader; };
const count = (t, what) => t.split(what).length - 1;

test('every thing reads a picture once, at one level; only a leaf has no bumps', () => {
  const kit = createKitMaterials({}), leaf = text(kit.leaf), solid = text(kit.solid);
  assert.equal(count(leaf + solid, 'textureGrad('), 0); assert.equal(count(leaf, 'textureLod(fc'), 2); assert.equal(count(solid, 'textureLod(fc'), 3);
  for (const t of [leaf, solid]) { assert.equal(count(t, '{'), count(t, '}')); assert.equal(count(t, '('), count(t, ')')); }
});

test('a matte leaf takes its light from its corners once the sky formula is there', () => {
  const leaf = () => matte(createKitMaterials({}).leaf), before = leaf();
  assert.equal(count(text(before), 'RE_Direct_Physical( directLight'), 1); // (?even=0: three's own light)
  evenLight({ image: { width: 4, height: 2, data: new Float32Array(32).fill(1) } });
  const after = leaf(), pixel = text(after);
  assert.equal(count(pixel, 'RE_Direct'), 0); assert.equal(count(pixel, 'vLeafSun.rgb * lit'), 1); assert.notEqual(after.customProgramCacheKey(), createKitMaterials({}).leaf.customProgramCacheKey());
  assert.equal(count(skyText(), '{'), 1); assert.equal(count(skyText(), '}'), 1);
});

test('a stack is filled in two steps: small pictures first, the same layers whole and the others later', async () => {
  const layers = [], open = { now: 0, most: 0 }, calls = [];
  const gl = new Proxy({ createTexture: () => ({}), getExtension: () => null, texSubImage3D: (...it) => { layers[it[4]] = it.at(-1).text; } }, { get: (own, key) => own[key] ?? (/^[a-z]/.test(key) ? (...it) => { calls.push([key, ...it]); } : key) });
  const renderer = { getContext: () => gl, state: { activeTexture() {}, bindTexture() {}, pixelStorei() {}, unbindTexture() {} } };
  const decode = async (blob, how) => { open.most = Math.max(open.most, ++open.now); await new Promise((done) => setTimeout(done, 3)); return { text: `${await blob.text()}${how.resizeWidth ? `>${how.resizeWidth}` : ''}`, close() { open.now--; } }; };
  const stack = createStack(256, 5, true, 4), bytes = new TextEncoder().encode('AABBCCDDEE'), at = (i) => [i * 2, 2];
  await fillStack(renderer, stack, bytes, [at(0), [...at(1), 64], [...at(2), 32]], { decode });
  assert.deepEqual(layers, ['AA', 'BB>256', 'CC>256']); assert.equal(open.most, 1, 'the app opens one at a time: the memory of one picture');
  const texture = stack.sourceTexture;
  await fillStack(renderer, stack, bytes, [at(1), at(2), at(3), at(4)], { decode, from: 1, most: 3 });
  assert.deepEqual(layers, ['AA', 'BB', 'CC', 'DD', 'EE']); assert.equal(open.most, 3); assert.equal(open.now, 0);
  assert.equal(stack.sourceTexture, texture); assert.equal(calls.filter(([name]) => name === 'texStorage3D').length, 1); assert.equal(calls.filter(([name]) => name === 'generateMipmap').length, 2);
});
