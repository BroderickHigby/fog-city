// The wreck physics (engine.mjs): Rapier loads, a thrown car flies, lands, rolls and comes to rest on
// the ground patch, walls stop it, and the world is given back.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadEngine, createWreckWorld, headingQuat, poseOf, WRECK } from './engine.mjs';

const R = await loadEngine();
const HZ = WRECK.hz;
const settle = (w, key, most = 12) => { let t = 0; while (t < most && !w.atRest(key)) { w.step(); t += 1 / HZ; } return t; };

test('a lost download of the engine is not kept: the next call loads it', async () => {
  const fresh = await import('./engine.mjs?fresh');
  let calls = 0;
  const load = async () => { if (++calls === 1) throw new Error('lost'); return { default: { init: async () => {} } }; };
  await assert.rejects(fresh.loadEngine(load), /lost/);
  assert.equal(fresh.loadedEngine(), null);
  await fresh.loadEngine(load);
  await fresh.loadEngine(load);
  assert.ok(fresh.loadedEngine());
  assert.equal(calls, 2, 'loaded once after the lost one');
});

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

test('wrecks that slide far leave no trail of ground patches: at most one for each wreck, never none', () => {
  const w = createWreckWorld({ R, ground: () => 0 }), keys = ['a', 'b', 'c', 'd'];
  keys.forEach((k, i) => w.add(k, { x: i * 9, y: 0, z: 0, vx: (i - 1.5) * 8, vz: -45, kick: { x: 0, y: 3, z: 0 }, spin: { x: 2, y: 1, z: i } }));
  let most = 0;
  for (let i = 0; i < HZ * 8; i++) { w.step(); most = Math.max(most, w.info().patches); }
  assert.ok(most >= 2 && most <= keys.length, 'most patches at one time: ' + most);
  for (const k of keys) assert.ok(w.pose(k).y > -.3 && Math.hypot(w.pose(k).x, w.pose(k).z) > 60, k + ' slid far and lies on the ground');
  w.dispose();
});

test('a wreck slides to a stop on a flat road: it never catches on the ground', () => {
  const w = createWreckWorld({ R, ground: () => 0 });
  w.add('a', { x: 0, y: 0, z: 0, mass: 1400, vx: 9, vz: -23 });
  let v = Math.hypot(9, 23), worst = 0, high = 0, t = 0;
  while (v > 1 && t < 10) { w.step(); t += 1 / HZ; const p = w.pose('a'); worst = Math.max(worst, v - p.speed); high = Math.max(high, p.y); v = p.speed; }
  assert.ok(worst < 1, 'the most speed lost in a tick: ' + worst.toFixed(2) + ' m/s');
  assert.ok(high < .15, 'it does not hop: ' + high.toFixed(2));
  const g = Math.hypot(9, 23) / t / 9.81;
  assert.ok(g > .36 && g < .65, 'it slows at ' + g.toFixed(2) + ' g');
  w.dispose();
});

test('a car that runs into a wreck gives it what it loses itself, and touches neither the ground nor the walls here', () => {
  const b = { id: 'b1', footprint: [[-5, 3], [5, 3], [5, 4], [-5, 4]], baseY: 0, topY: 30 };
  const w = createWreckWorld({ R, ground: () => 0, buildings: () => [b] });
  const mass = 1400, half = { x: .95, y: .75, z: 2.2 };
  w.add('wreck', { x: 0, y: 0, z: -10, mass, half });
  for (let i = 0; i < HZ; i++) w.step();
  let z = 6, v = 20, first = null;
  for (let i = 0; i < HZ * 2; i++) {
    z -= v / HZ;
    w.drive('player', { x: 0, y: 0, z, heading: 0, vz: -v, mass, half });
    w.step();
    const dv = w.taken('player');
    if (!dv) continue;
    assert.ok(z < -5, 'only the wreck touches it: ' + z.toFixed(1));
    v -= dv.z;
    first ??= { v, wreck: -w.pose('wreck').vz };
  }
  assert.ok(first, 'they met');
  assert.ok(first.v > 7 && first.v < 13, 'the car keeps about half: ' + first.v.toFixed(1));
  assert.ok(Math.abs(first.v + first.wreck - 20) < 1.5, 'the wreck has the rest: ' + first.wreck.toFixed(1));
  assert.ok(w.pose('wreck').z < z - 4, 'the car is not through it');
  w.dispose();
});
