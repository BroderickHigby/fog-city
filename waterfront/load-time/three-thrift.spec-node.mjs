import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import * as T from 'three';
import { THRIFT, thriftyThree } from './three-thrift.mjs';

const file = path.join(path.dirname(createRequire(import.meta.url).resolve('three')), 'three.module.js'), three = readFileSync(file, 'utf8');

test('the lines are in this three.js as often as said, and the changed file is still a program', () => {
  const text = thriftyThree(three), dir = mkdtempSync(path.join(os.tmpdir(), 'three-thrift-'));
  try { writeFileSync(path.join(dir, 'three.module.mjs'), text); execFileSync(process.execPath, ['--check', path.join(dir, 'three.module.mjs')]); } finally { rmSync(dir, { recursive: true }); }
  for (const [from, , to] of THRIFT) assert.ok(!text.includes(from) && text.includes(to));
});

test('another three.js stops the build', () => {
  assert.throws(() => thriftyThree(three.replace('flipSided: material.side === BackSide,', 'flipSided: isBack,')), /three\.js has changed: 1 times expected, 0 times found: flipSided/);
  assert.throws(() => thriftyThree(thriftyThree(three)), /three\.js has changed/);
});

/** The value of one line of getParameters() for a kind of shader and a side. */
const value = (line, shaderID, side) => new Function('shaderID', 'material', 'DoubleSide', 'BackSide', `return ({ ${line} })`)(shaderID, { side }, T.DoubleSide, T.BackSide);
const sides = [T.FrontSide, T.BackSide, T.DoubleSide];

test('the side is out of the text where nothing reads it, and a lit front equals a lit two-sided surface', () => {
  const [, [doubles, , doubled], [flips, , flipped]] = THRIFT;
  for (const id of ['physical', 'lambert', 'phong', 'toon']) assert.deepEqual(sides.map((s) => [value(doubled, id, s).doubleSided, value(flipped, id, s).flipSided]), [[true, false], [false, true], [true, false]], id);
  for (const id of ['depth', 'distance']) assert.deepEqual(sides.map((s) => [value(doubled, id, s).doubleSided, value(flipped, id, s).flipSided]), [[false, false], [false, false], [false, false]], id);
  // (a mirror picture on paint without light does turn its normal for the back)
  for (const id of ['basic', 'points', 'sprite']) assert.deepEqual(sides.map((s) => [value(doubled, id, s).doubleSided, value(flipped, id, s).flipSided]), [[false, false], [false, true], [false, false]], id);
  // (shaders of the game's own, and three's others: as three.js has them)
  for (const id of [undefined, 'normal', 'matcap', 'shadow']) for (const s of sides) assert.deepEqual([value(doubled, id, s), value(flipped, id, s)], [value(doubles, id, s), value(flips, id, s)], String(id));
});

test('a shadow is read from its picture of depths; the one of colors, which nobody reads, has one byte for each pixel', () => {
  const text = thriftyThree(three), [, , made] = THRIFT.find(([from]) => from.startsWith('shadow.map = ')), shadow = {};
  assert.ok(text.includes('if ( light.shadow.map.texture.format === RGFormat ) {') && text.includes('shadowMap = light.shadow.map.depthTexture || light.shadow.map.texture;')); // (the colors only of a kind of shadow with two channels: VSM)
  new Function('shadow', 'WebGLRenderTarget', 'RedFormat', '_shadowMapSize', made)(shadow, T.WebGLRenderTarget, T.RedFormat, { x: 3072, y: 3072 });
  assert.deepEqual([shadow.map.width, shadow.map.height, shadow.map.texture.format, shadow.map.texture.type], [3072, 3072, T.RedFormat, T.UnsignedByteType]);
});

/** Every text of three.js that asks for the side, by the shaders that hold it. */
test('only the shaders that turn a normal ask whether a surface has two sides', () => {
  const chunks = Object.entries(T.ShaderChunk), asks = (name) => chunks.filter(([, text]) => new RegExp(`\\b${name}\\b`).test(text)).map(([chunk]) => chunk).sort();
  assert.deepEqual(asks('DOUBLE_SIDED'), ['normal_fragment_begin', 'normal_fragment_maps']);
  assert.deepEqual(asks('FLIP_SIDED'), ['defaultnormal_vertex', 'normal_fragment_maps', 'normal_vertex'].filter((c) => asks('FLIP_SIDED').includes(c)));
  const holds = (id, chunk) => ['vertexShader', 'fragmentShader'].some((k) => T.ShaderLib[id][k].includes(`#include <${chunk}>`));
  for (const id of ['basic', 'depth', 'points', 'sprite', 'dashed']) assert.ok(!holds(id, 'normal_fragment_begin') && !holds(id, 'normal_fragment_maps') && !holds(id, 'normal_vertex'), id);
  assert.ok(!holds('depth', 'defaultnormal_vertex'));
  // the turn itself: times 1 for a face that is seen from the front
  assert.match(T.ShaderChunk.normal_fragment_begin, /float faceDirection = gl_FrontFacing \? 1\.0 : - 1\.0;/);
  assert.match(T.ShaderChunk.normal_fragment_begin, /#ifdef DOUBLE_SIDED\s+normal \*= faceDirection;\s+#endif/);
});
