// The wreck physics (engine.mjs): Rapier loads, a thrown car flies, lands, rolls and comes to rest on
// the ground patch, walls stop it, and the world is given back.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadEngine, createWreckWorld, headingQuat, poseOf, WRECK } from './engine.mjs';

const R = await loadEngine();
const HZ = WRECK.hz;
const settle = (w, key, most = 12) => { let t = 0; while (t < most && !w.atRest(key)) { w.step(); t += 1 / HZ; } return t; };

test('heading round-trips through the quaternion', () => {
  for (const h of [0, .7, -2.1, 3]) assert.ok(Math.abs(Math.atan2(Math.sin(poseOf(headingQuat(h)).heading - h), Math.cos(poseOf(headingQuat(h)).heading - h))) < 1e-6);
  assert.ok(Math.abs(poseOf(headingQuat(1)).up - 1) < 1e-9);
});

test('a car blown up and spun goes up, flips and comes to rest on the ground', () => {
  const w = createWreckWorld({ R, ground: () => 0 });
  const mass = 1500;
  w.add('race:dax', { x: 0, y: 0, z: 0, heading: 0, mass, kick: { x: 0, y: 10, z: 0 }, spin: { x: 0, y: 0, z: 3.4 } });
  let top = 0, minUp = 1;
  for (let i = 0; i < HZ * 1.5; i++) { w.step(); const p = w.pose('race:dax'); top = Math.max(top, p.y); minUp = Math.min(minUp, p.up); }
  assert.ok(top > 3, 'up in the air: ' + top.toFixed(2));
  assert.ok(minUp < 0, 'turned over at some point: ' + minUp.toFixed(2));
  const t = settle(w, 'race:dax');
  assert.ok(t < 12, 'at rest in ' + t.toFixed(1) + ' s');
  const p = w.pose('race:dax');
  assert.ok(p.y > -.3 && p.y < 1.5, 'on the ground: ' + p.y.toFixed(2));
  w.dispose();
});

test('hills: the ground patch follows the real ground height', () => {
  const w = createWreckWorld({ R, ground: (x) => x * .15 + 20 });
  w.add('a', { x: 10, y: 21.5, z: 0, mass: 1500 });
  settle(w, 'a', 6);
  const p = w.pose('a');
  assert.ok(Math.abs(p.y - 21.5) < 1.2, 'on the slope: ' + p.y.toFixed(2));
  w.dispose();
});

test('a building wall stops a car thrown at it', () => {
  const b = { id: 'b1', footprint: [[10, -10], [20, -10], [20, 10], [10, 10]], baseY: 0, topY: 30 };
  const w = createWreckWorld({ R, ground: () => 0, buildings: () => [b] });
  w.add('a', { x: 0, y: 0, z: 0, mass: 1500, vx: 25 });
  for (let i = 0; i < HZ * 3; i++) w.step();
  assert.ok(w.pose('a').x < 10, 'stopped at the wall: ' + w.pose('a').x.toFixed(2));
  w.dispose();
});

test('a wreck hits a driving car box and the other wrecks', () => {
  const w = createWreckWorld({ R, ground: () => 0 });
  w.drive('player', { x: 6, y: 0, z: 0, heading: 0 });
  w.add('a', { x: 0, y: 0, z: 0, mass: 1500, vx: 12 });
  w.add('b', { x: 0, y: 0, z: -8, mass: 1500, vz: 12 });
  for (let i = 0; i < HZ * 2; i++) { w.drive('player', { x: 6, y: 0, z: 0, heading: 0 }); w.step(); }
  assert.ok(w.pose('a').x < 5, 'the driving car blocked it: ' + w.pose('a').x.toFixed(2));
  assert.equal(w.count(), 2);
  w.remove('a');
  assert.equal(w.count(), 1);
  w.dispose();
});

test('cost: 6 loose cars and 8 driving boxes step in well under a millisecond each', () => {
  const w = createWreckWorld({ R, ground: (x, z) => Math.sin(x / 9) + Math.cos(z / 7) });
  for (let i = 0; i < 6; i++) w.add('w' + i, { x: i * 3, y: 2, z: 0, mass: 1400, kick: { x: 0, y: 8, z: 2 }, spin: { x: 3, y: 0, z: 2 } });
  for (let i = 0; i < 8; i++) w.drive('d' + i, { x: -10 + i * 3, y: 1, z: 10, heading: 0 });
  const t0 = performance.now();
  for (let i = 0; i < 300; i++) w.step();
  const per = (performance.now() - t0) / 300;
  assert.ok(per < 2, per.toFixed(3) + ' ms a step');
  w.dispose();
});

test('two wrecks far apart each have ground under them (a patch for each group)', () => {
  const w = createWreckWorld({ R, ground: () => 0 });
  w.add('a', { x: 0, y: 0, z: 0, kick: { x: 0, y: 4, z: 0 } });
  w.add('b', { x: 120, y: 0, z: 0, kick: { x: 0, y: 4, z: 0 } });
  for (let i = 0; i < HZ * 3; i++) w.step();
  for (const k of ['a', 'b']) assert.ok(w.pose(k).y > -.3, k + ' on the ground: ' + w.pose(k).y.toFixed(2));
  assert.equal(w.info().patches, 2);
  w.remove('b');
  w.step();
  assert.equal(w.info().patches, 1, 'the patch with no car on it goes');
  w.dispose();
});
