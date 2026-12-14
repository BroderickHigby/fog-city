import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import { createLook } from './index.js';

test('the depth fallback keeps soft directional shadows and leaves point shadows alone', () => {
  const renderer = { shadowMap: { enabled: true } };
  const original = T.ShaderChunk.shadowmap_pars_fragment;
  createLook(renderer, { level: 'medium', manualShadows: true });
  assert.equal(renderer.shadowMap.type, T.BasicShadowMap);
  assert.ok(renderer.shadowMap.enabled);
  const source = T.ShaderChunk.shadowmap_pars_fragment;
  const point = 'float getPointShadow(';
  assert.ok(original.includes(point));
  assert.equal(source.slice(source.indexOf(point)), original.slice(original.indexOf(point)));
  assert.ok(source.includes('shadow += wx[x] * wy[y] * lit;'));
  assert.ok(source.includes('float lit = step(shadowCoord.z, depth);'));
  assert.ok(source.includes('float lit = step(depth, shadowCoord.z);'));
  assert.ok(source.indexOf('float lookEdge') > source.indexOf('shadow += wx[x]'));
  assert.ok(source.includes('sampler2DShadow'), 'retain hardware shaders for other renderers');
});
