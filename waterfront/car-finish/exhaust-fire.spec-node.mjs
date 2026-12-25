// node --test waterfront/car-finish/exhaust-fire.spec-node.mjs
// The boost's fire (exhaust-fire.js): it lights at once and dies fast, sits on the car's own pipes and is not drawn at rest.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Object3D } from 'three';
import { burn, createExhaustFire, FIRE, noiseVolume, PIPES } from './exhaust-fire.js';

const DT = 1 / 60, pose = { x: 10, y: 2, z: -5, heading: 0 };

test('a boost lights in about a tenth of a second, its first punch burns higher, and it dies within 0.3 s', () => {
  let p = 0;
  for (let i = 0; i < 6; i++) p = burn(p, 1, DT);
  assert.ok(p > .9 && p <= 1.05, String(p));
  let punch = 0;
  for (let i = 0; i < 12; i++) punch = burn(punch, 2, DT);
  assert.ok(punch > p + .2, String(punch));
  for (const from of [p, punch]) {
    let q = from;
    for (let i = 0; i < 18; i++) q = burn(q, 0, DT);
    assert.ok(q <= .03, String(q));
  }
});

test('nothing is drawn at rest; a burning fire covers both pipes and reaches back behind the car', () => {
  const fire = createExhaustFire(), pipes = PIPES['foschia-spider'];
  fire.update(DT, 0, pose, null, pipes);
  assert.equal(fire.group.visible, false);
  for (let i = 0; i < 12; i++) fire.update(DT, 1, pose, null, pipes);
  assert.equal(fire.group.visible, true);
  fire.box.geometry.computeBoundingBox();
  const { min, max } = fire.box.geometry.boundingBox;
  assert.ok(min.x < -pipes[0] && max.x > pipes[0] && min.y < pipes[1] && max.y > pipes[1]);
  assert.ok(min.y > 0, 'above the road');
  assert.ok(max.z - pipes[2] >= FIRE.punch, 'the longest flame fits in its box');
  for (let i = 0; i < 90; i++) fire.update(DT, 0, pose, null, pipes);
  assert.equal(fire.group.visible, false);
});

test('the noise fills its range and repeats at its edges without a step', () => {
  const n = 16, v = noiseVolume(n), at = (x, y, z) => v[((z + n) % n) * n * n + ((y + n) % n) * n + (x + n) % n];
  assert.equal(v.length, n ** 3);
  let edge = 0, inside = 0;
  for (let y = 0; y < n; y++) for (let z = 0; z < n; z++) { edge += Math.abs(at(n - 1, y, z) - at(0, y, z)); inside += Math.abs(at(7, y, z) - at(8, y, z)); }
  assert.ok(edge < inside * 2.5, edge + ' against ' + inside);
});

test('the fire leans, turns and flies with the drawn car', () => {
  const fire = createExhaustFire(), body = new Object3D();
  body.position.set(4, 7, -3); // (in the air, nose up, rolled over a little)
  body.rotation.set(.4, 1.1, -.3);
  for (let i = 0; i < 6; i++) fire.update(DT, 1, pose, body, PIPES['foschia-spider']);
  assert.ok(fire.group.position.distanceTo(body.position) < 1e-6);
  assert.ok(fire.group.quaternion.angleTo(body.quaternion) < 1e-6);
});

test('the blue at the pipe ends within 25 cm: the driving camera sees little more than half a metre of the jet', () => {
  assert.ok(FIRE.blue * FIRE.punch < .25, String(FIRE.blue * FIRE.punch));
  assert.equal(createExhaustFire().box.material.defines.BLUE_END, FIRE.blue.toFixed(3));
});
