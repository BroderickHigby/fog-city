import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import { makeCar } from '../src/sim/car.ts';
import { DT } from '../src/sim/contract.ts';
import { restingSuspension } from './suspension.mjs';
import { tireFeedback } from './tire-feedback.mjs';
import { createTireTrails } from './tire-trails.js';

const car = { ...makeCar(0, 0, 0, 0), speed: 20 };
const contact = (state = car, wet = 1, puddleAt = () => 1) =>
  tireFeedback(state, restingSuspension(), 0, wet, undefined, { puddleAt });
const dry = contact(car, 0);

function setup() {
  const before = globalThis.document;
  const gradient = () => ({ addColorStop() {} });
  const ink = { createLinearGradient: gradient, createRadialGradient: gradient, fillRect() {} };
  globalThis.document = { createElement: () => ({ getContext: () => ink }) };
  try {
    const scene = new T.Scene();
    const trails = createTireTrails(scene, () => 0, { contact: () => 0 });
    const points = scene.children.filter(o => o.isPoints);
    assert.equal(points.length, 1);
    return { trails, spray: points[0] };
  } finally { globalThis.document = before; }
}

test('a wet rear pair throws a low wake that fans out, widens and thins as it ages', () => {
  const { trails, spray } = setup();
  const rear = contact(car, 1, (_, z) => Number(z > 0));
  for (let i = 0; i < 10 && !trails.info().drops; i++) trails.tick(rear, DT);
  assert.equal(trails.info().drops, 2);
  const { position, wake } = spray.geometry.attributes;
  assert.ok(position.getZ(0) > rear[2].z);
  assert.ok(wake.getW(0) > 0 && wake.getW(1) > 0, 'both trail the forward motion');
  assert.ok(wake.getZ(0) < 0 && wake.getZ(1) > 0, 'opposite outward velocities');
  const width = wake.getX(0), opacity = wake.getY(0);
  for (let i = 0; i < 11; i++) trails.tick(dry, DT);
  assert.equal(trails.info().drops, 2);
  assert.ok(position.getX(0) < rear[2].x && position.getX(1) > rear[3].x);
  assert.ok(position.getY(0) > 0.216 && position.getY(0) < 0.6);
  assert.ok(wake.getX(0) > width && wake.getY(0) < opacity && wake.getY(0) > 0);
  for (let i = 0; i < 30; i++) trails.tick(dry, DT);
  assert.equal(trails.info().drops, 0);
  assert.equal(spray.visible, false);
});

test('one fixed spray pool, with no emission on dry ground, at rest, off puddles or in the air', () => {
  const { trails, spray } = setup();
  assert.equal(spray.geometry.attributes.position.count, 96);
  const wet = contact();
  for (let i = 0; i < 180; i++) {
    trails.tick(wet, DT);
    assert.ok(trails.info().drops <= 96);
  }
  assert.ok(spray.visible);
  trails.reset();
  assert.equal(spray.visible, false);
  assert.equal(trails.info().drops, 0);
  for (const patches of [dry, contact({ ...car, speed: 0 }), contact(car, 1, () => 0), contact({ ...car, grounded: false })]) {
    for (let i = 0; i < 60; i++) trails.tick(patches, DT);
    assert.equal(trails.info().drops, 0);
  }
});

test('the points use their individual diameters and density with the scene fog and lighting', () => {
  const { trails, spray } = setup();
  const shader = { ...T.ShaderLib.points };
  spray.material.onBeforeCompile(shader);
  assert.match(shader.vertexShader, /size \* wake\.x/);
  assert.match(shader.fragmentShader, /diffuseColor\.a \*= .*vDensity/);
  assert.match(shader.fragmentShader, /#include <fog_fragment>/);
  assert.equal(spray.material.depthWrite, false);
  const gray = spray.material.color.clone();
  for (const [weather, light] of [['fog', 0.8], ['night', 0.2], ['dusk', 0.5], ['clear', 1]]) {
    trails.setWeather(weather);
    assert.ok(spray.material.color.equals(gray.clone().multiplyScalar(light)));
  }
});
