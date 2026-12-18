import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from 'three';
import { LAWN_COVER, rasterLawns, lawnRect } from './lawn-cover.mjs';
import { installNearCover, installFarCover, setLawnCover, lawnCoverUniforms } from './ground-cover.js';
import { GRASS_RADIUS } from '../../src/render/grass.ts';
import { MASK } from '../far-city/mask-layout.mjs';

const small = { size: 8, x0: 0, z0: 0, spanM: 80, sub: 4, skip: [] }; // 10 m texels
const square = (x0, z0, x1, z1) => [x0, z0, x1, z0, x1, z1, x0, z1];
const at = (data, layout, i, k) => data[k * layout.size + i] / 255;

test('a lawn covers its texels in proportion to its area, holes cut out, edges exact across a row', () => {
  const data = rasterLawns([{ rings: [square(10, 10, 50, 40), square(20, 20, 30, 30)] }], small);
  assert.equal(at(data, small, 1, 1), 1, 'inside');
  assert.equal(at(data, small, 2, 2), 0, 'the hole');
  assert.equal(at(data, small, 0, 1), 0, 'west of the lawn');
  assert.equal(at(data, small, 5, 1), 0, 'east of the lawn');
  assert.equal(at(data, small, 1, 4), 0, 'south of the lawn');
  // Half a texel: a lawn edge through the middle of a row's texels.
  const half = rasterLawns([{ rings: [square(15, 10, 45, 20)] }], small);
  assert.ok(Math.abs(at(half, small, 1, 1) - 0.5) < 0.01 && Math.abs(at(half, small, 4, 1) - 0.5) < 0.01);
  assert.equal(at(half, small, 2, 1), 1);
  let sum = 0;
  for (const v of half) sum += v / 255;
  assert.ok(Math.abs(sum * 100 - 300) < 3, 'the coverage adds up to the lawn area (300 m2)');
});

test('pieces split at a shared edge add up; overlaps clamp; skipped areas and bad rings are left out', () => {
  const split = rasterLawns([{ rings: [square(10, 10, 15, 20)] }, { rings: [square(15, 10, 20, 20)] }], small);
  assert.equal(at(split, small, 1, 1), 1);
  const twice = rasterLawns([{ rings: [square(10, 10, 20, 20)] }, { rings: [square(10, 10, 20, 20)] }], small);
  assert.equal(at(twice, small, 1, 1), 1);
  const skipped = rasterLawns([{ rings: [square(10, 10, 20, 20)] }], { ...small, skip: [[0, 0, 30, 30]] });
  assert.equal(at(skipped, small, 1, 1), 0);
  const none = rasterLawns([{ rings: [[1, 2]] }, { rings: [] }, null, { rings: [square(-50, -50, -40, -40)] }], small);
  assert.ok(none.every(v => v === 0), 'nothing outside the square, nothing from a broken ring');
});

test('every mapped lawn of the city is inside the texture, and the shipped lawns get covered', () => {
  assert.deepEqual([LAWN_COVER.x0, LAWN_COVER.z0, LAWN_COVER.spanM], [MASK.x0, MASK.z0, MASK.spanM]);
  assert.deepEqual(lawnRect(LAWN_COVER), [MASK.x0, MASK.z0, 1 / MASK.spanM, 1]);
  const doc = JSON.parse(fs.readFileSync(new URL('../../public/tiles/sf/street-grass.json', import.meta.url), 'utf8'));
  for (const lawn of doc.grass) for (const r of lawn.rings) for (let i = 0; i < r.length; i += 2) {
    assert.ok(r[i] > LAWN_COVER.x0 && r[i] < LAWN_COVER.x0 + LAWN_COVER.spanM && r[i + 1] > LAWN_COVER.z0 && r[i + 1] < LAWN_COVER.z0 + LAWN_COVER.spanM, lawn.id);
  }
  const covered = setLawnCover(doc.grass);
  assert.ok(covered > 20000, `lawn texels: ${covered}`);
  const { fcLawnMask, fcLawnRect } = lawnCoverUniforms();
  assert.equal(fcLawnMask.value.image.width, LAWN_COVER.size);
  assert.equal(fcLawnRect.value.w, 1);
  // A narrow median lawn (40 m) far from the open hills, grey before this layer.
  const cell = LAWN_COVER.spanM / LAWN_COVER.size, data = fcLawnMask.value.image.data;
  const texel = (x, z) => data[Math.floor((z - LAWN_COVER.z0) / cell) * LAWN_COVER.size + Math.floor((x - LAWN_COVER.x0) / cell)] / 255;
  assert.ok(texel(-1650, 5377) > 0.9, 'the median lawn');
  assert.equal(texel(-1650, 5320), 0, 'the block south of it');
});

test('the near and far ground read the lawns, the near ground only past the turf radius', t => {
  t.mock.method(THREE.TextureLoader.prototype, 'load', () => new THREE.Texture());
  const compile = (install) => {
    const material = new THREE.MeshStandardMaterial({ vertexColors: true });
    install(material);
    const shader = { ...THREE.ShaderLib.standard, uniforms: {} };
    material.onBeforeCompile(shader, null);
    return { material, shader };
  };
  const near = compile(installNearCover);
  assert.match(near.material.customProgramCacheKey(), /wf:ground-cover:v2/);
  assert.equal(near.shader.uniforms.fcLawnMask, lawnCoverUniforms().fcLawnMask);
  assert.match(near.shader.fragmentShader, /fcSutroGround\( fcLawnTint\( diffuseColor\.rgb, fcLawn \)/);
  assert.ok(near.shader.fragmentShader.includes(`smoothstep( ${(GRASS_RADIUS - 130).toFixed(1)}, ${(GRASS_RADIUS - 30).toFixed(1)}, distance( cameraPosition.xz`), 'fades in before the turf ends');
  const far = compile(installFarCover);
  assert.match(far.material.customProgramCacheKey(), /wf:far-cover:v2/);
  assert.equal(far.shader.uniforms.fcLawnRect, lawnCoverUniforms().fcLawnRect);
  assert.match(far.shader.fragmentShader, /fcLawnAt\( vFarWorld\.xz \)/);
});
