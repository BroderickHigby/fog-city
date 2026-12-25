import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import { createRaceFx, FX } from './fx.js';

test('the rivals near the camera breathe fire on a boost, a few at a time, and it goes out with the boost', () => {
  const camera = new T.PerspectiveCamera(), fx = createRaceFx(new T.Scene(), camera, () => 0);
  const car = (key, x, boost) => ({ key, pose: { x, y: 0, z: 0, heading: 0, speed: 30, lateral: 0 }, boost });
  const behind = car('race:z', 0, true); // (the camera looks north, to -z)
  behind.pose.z = 20;
  const run = (others, frames = 30) => { for (let i = 0; i < frames; i++) fx.update(1 / 60, { racing: true, car: null, others }); };
  const burning = () => fx.spare.filter((f) => f.fire.group.visible).map((f) => f.key);
  run([behind, car('race:a', 5, true), car('race:b', 200, true), car('race:c', 9, false)]);
  assert.deepEqual(burning(), ['race:a']); // (z is behind the camera, b is far away, c has no boost)
  run([car('race:a', 5, true), car('race:c', 9, true), car('race:d', 12, true)]);
  assert.deepEqual(burning(), ['race:a', 'race:c']);
  assert.equal(burning().length, FX.otherFire.count);
  assert.ok(Math.abs(fx.spare[1].fire.group.position.x - 9) < 1e-6);
  run([car('race:a', 5, false), car('race:c', 9, false), car('race:d', 12, true)], 60);
  assert.deepEqual(burning(), ['race:d']);
  run([], 60);
  assert.deepEqual(burning(), []);
});

test('a boost starts with flames and thin sparks from the pipes, with no round flash and no round dots', () => {
  const scene = new T.Scene(), fx = createRaceFx(scene, new T.PerspectiveCamera(), () => 0);
  const car = { x: 0, y: 0, z: -12, heading: 0, speed: 30, lateral: 0 };
  const step = (boost) => fx.update(1 / 60, { racing: true, car, others: [], boost });
  step(0);
  assert.equal(fx.info().sparks, 0);
  step(2);
  const { flashes, sparksLive, sparks } = fx.info();
  assert.deepEqual({ flashes, sparksLive }, { flashes: 0, sparksLive: 0 });
  assert.ok(sparks >= FX.burst.sparks, `${sparks} thin sparks`);
  assert.ok(scene.getObjectsByProperty('name', 'race:nos-flash').every((flash) => !flash.visible));
  assert.ok(fx.flames.player.group.visible, 'the flames burn from the first frame');
  const lit = sparks;
  step(2);
  // (the fire itself adds an ember now and then)
  assert.ok(fx.info().sparks < lit + FX.burst.sparks, 'one spray at the start of a boost, not one a frame');
});
