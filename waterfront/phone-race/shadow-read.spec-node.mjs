// node --test waterfront/phone-race/shadow-read.spec-node.mjs
import assert from 'node:assert/strict';
import test from 'node:test';
import { ShaderChunk } from 'three';
import { readShadowLess } from './shadow-read.js';

test("three's shadow text is the one it changes, and nothing else changes", () => {
  const before = ShaderChunk.shadowmap_pars_fragment, chunks = { shadowmap_pars_fragment: before };
  readShadowLess(chunks);
  const after = chunks.shadowmap_pars_fragment, body = after.slice(after.indexOf('float getShadow( sampler2DShadow'), after.indexOf('#elif defined( SHADOWMAP_TYPE_VSM )'));
  assert.equal((body.match(/texture\(/g) ?? []).length, 4); assert.doesNotMatch(body, /vogel|phi/);
  assert.match(body, /if \( frustumTest \) \{[\s\S]*\}\s*return mix\( 1\.0, shadow, shadowIntensity \);/);
  const rest = '#elif defined( SHADOWMAP_TYPE_VSM )';
  assert.equal(after.slice(after.indexOf(rest)), before.slice(before.indexOf(rest))); assert.equal(ShaderChunk.shadowmap_pars_fragment, before);
  assert.throws(() => readShadowLess(chunks), /another one/);
});
