import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import { createLook } from './index.js';
import { smoothShadowEdges, splineTaps } from './depth-filter.js';

const chunk = T.ShaderChunk.shadowmap_pars_fragment; // before any look changes it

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

test('the sun shadow takes four placed taps, without the noise per pixel', () => {
  const out = smoothShadowEdges(chunk);
  assert.notEqual(out, chunk, 'three still has the filter this replaces');
  assert.ok(!/vogelDiskSample\( \d, 5, phi \) \* radius, shadowCoord\.z/.test(out));
  // a straight edge read through the taps: smooth, rising, and dark and lit where it should be
  const step = (x) => { const i = Math.floor(x - 0.5), f = x - 0.5 - i, lit = (k) => (k >= 20 ? 1 : 0); return lit(i) * (1 - f) + lit(i + 1) * f; };
  const read = (x) => splineTaps(x).reduce((s, t) => s + t.weight * step(t.x), 0);
  let last = 0;
  for (let x = 17; x <= 23; x += 0.05) { const v = read(x); assert.ok(v >= last - 1e-9 && v - last < 0.04, `${x}: ${last} to ${v}`); last = v; }
  assert.ok(Math.abs(read(17)) < 1e-9 && Math.abs(read(23) - 1) < 1e-9);
  assert.ok(Math.abs(read(20) - 0.5) < 1e-9, 'the edge stays where it was');
});
