import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import { SHADE_MARGIN, SKY_SHARE, hiddenSky, skyShadeMaterial, skyShadeQuad } from './sky-shade.mjs';
import { POOL_LEVEL } from '../night-lights/head-pools.mjs';
import { parkingShade } from '../parked-detail.mjs';

const at = (x, z) => hiddenSky(x, z, 1, 2.4);

test('the sky is hidden under the floor, half at the edge and open a margin out', () => {
  assert.ok(at(0, 0) > .95);
  assert.ok(Math.abs(at(1, 0) - .5) < .02 && Math.abs(at(0, 2.4) - .5) < .02);
  assert.ok(at(1.4, 0) < .35 && at(1.4, 0) > .15);
  assert.equal(at(1 + SHADE_MARGIN, 0), 0);
  assert.equal(at(1 + SHADE_MARGIN, 2.4 + SHADE_MARGIN), 0);
  for (let x = 0, was = 1; x < 2.4; x += .05) { const now = at(x, 0); assert.ok(now <= was + 1e-9); was = now; }
});

test('each tire stands in darker shade than the edge between them', () => {
  for (const x of [-.95, .95]) for (const z of [-1.46, 1.46]) assert.ok(at(x, z) > at(x, 0) + .1);
});

test('the sun leaves less of the shade than a gray sky, and every weather with lamps is known', () => {
  assert.ok(SKY_SHARE.clear < SKY_SHARE.dusk && SKY_SHARE.dusk < SKY_SHARE.fog);
  for (const weather of Object.keys(POOL_LEVEL)) assert.ok(SKY_SHARE[weather] > 0);
});

test('the shader patch still finds its places in the three.js shadow shader', () => {
  const { vertexShader, fragmentShader } = T.ShaderLib.shadow;
  const shader = { uniforms: {}, vertexShader, fragmentShader };
  skyShadeMaterial().onBeforeCompile(shader);
  assert.match(shader.vertexShader, /vShade = vec4/);
  assert.match(shader.fragmentShader, /opacity \* hiddenSky\(.*getShadowMask/);
});

test('the quads reach a margin past the car, one by one and in a batch', () => {
  const { width, height } = skyShadeQuad(2, 4.8).geometry.parameters;
  assert.deepEqual([width, height], [2 + 2 * SHADE_MARGIN, 4.8 + 2 * SHADE_MARGIN]);
  for (const sky of [true, false]) {
    const scene = new T.Group(), shade = parkingShade(scene, 1, sky);
    shade.place(0, new T.Matrix4(), 2, 4.8);
    const m = new T.Matrix4();
    shade.mesh.getMatrixAt(0, m);
    assert.ok(Math.abs(m.elements[0] - (sky ? 2 + 2 * SHADE_MARGIN : 2.72)) < 1e-6);
    shade.dispose();
    assert.equal(scene.children.length, 0);
  }
});

test('a car thrown up by a crash leaves a wide faint shade, not a black plate', () => {
  const step = (lift) => { let most = 0; for (let x = 0; x < 2; x += .05) most = Math.max(most, Math.abs(hiddenSky(x, 0, 1, 2.4, lift) - hiddenSky(x + .05, 0, 1, 2.4, lift))); return most; };
  assert.ok(hiddenSky(0, 0, 1, 2.4) > .9);
  assert.ok(hiddenSky(0, 0, 1, 2.4, 2) < .75);
  assert.ok(step(1) < .1, `the edge at 3 ft: ${step(1).toFixed(2)} in 2 inches`);
});
