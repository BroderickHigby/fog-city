// Light street objects fall when the car hits them (drive notes 2026-11-29, item 3).
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeCar } from '../../src/sim/car.ts';
import { createKnocks, KNOCK, KNOCKABLE_KINDS, knockMass } from './knocks.mjs';

const DT = 1 / 60;
/** A car driving north (-z) at v toward one object 20 m ahead (offset `side` to its right). */
function run(kind, v, { side = 0, seconds = 4 } = {}) {
  const knocks = createKnocks();
  const item = { key: 'test:' + kind, kind, x: side, z: -20, y: 0, yaw: 0, r: 0.31, mass: knockMass(kind) };
  knocks.add({ near: (p, reach) => (Math.hypot(item.x - p.x, item.z - p.z) < reach + 2 ? [item] : []) });
  let car = { ...makeCar(0, 0, 0, 0), speed: v };
  let before = null, after = null;
  const trace = [];
  for (let i = 0; i < seconds * 60; i++) {
    // (the car rolls straight on at its speed: only the knock changes it)
    const next = { ...car, z: car.z - car.speed * DT };
    const was = knocks.knocked(item.key);
    car = knocks.step(next, DT);
    if (!was && knocks.knocked(item.key)) { before = next.speed; after = car.speed; }
    const p = knocks.pose(item.key);
    trace.push(p ? { ...p } : null);
  }
  return { knocks, item, before, after, pose: knocks.pose(item.key), trace, car };
}

test('a litter bin at 20 m/s is knocked: thrown ahead and aside, tumbling, at rest on its side within 4 s', () => {
  const r = run('litter-bin', 20, { seconds: 6 });
  assert.ok(r.before !== null, 'the bin was hit');
  const loss = 1 - r.after / r.before;
  assert.ok(loss > 0.01 && loss <= KNOCK.most + 1e-9, 'small speed cost ' + loss);
  assert.ok(r.pose.rest && Math.abs(Math.abs(Math.cos(r.pose.tilt))) < 1e-6, 'lies on its side');
  const restAt = r.trace.findIndex((p) => p?.rest) * DT;
  assert.ok(restAt > 0.3 && restAt < 4, 'comes to rest in ' + restAt + ' s');
  const moved = Math.hypot(r.pose.x - r.item.x, r.pose.z - r.item.z);
  assert.ok(moved > 4 && moved < 20, 'thrown ' + moved + ' m');
  // thrown clear of the car's path: it lands out to the side, never under the car that hit it
  assert.ok(Math.min(...r.trace.filter(Boolean).map((p, i) => Math.abs(p.x))) >= 0 && Math.abs(r.pose.x) > 1.5, 'out to the side ' + r.pose.x);
  assert.ok(Math.max(...r.trace.filter(Boolean).map((p) => p.y)) > 0.05, 'it hops');
  // the car is not slowed again by the lying bin and keeps its grip
  assert.equal(r.car.grip, 1);
  assert.equal(r.knocks.info().knocked, 1);
});

test('at race speed (45 m/s) every light kind costs the car at most 8% and is thrown no more than 40 m', () => {
  for (const kind of KNOCKABLE_KINDS) {
    const r = run(kind, 45);
    const loss = 1 - r.after / r.before;
    assert.ok(loss > 0 && loss <= KNOCK.most + 1e-9, kind + ' loss ' + loss);
    assert.ok(Math.hypot(r.pose.x - r.item.x, r.pose.z - r.item.z) < 40, kind);
  }
});

test('struck off-centre, the object goes out to that side; a car that misses it leaves it standing', () => {
  const right = run('litter-bin', 20, { side: 1.0 });
  assert.ok(right.pose.x > 1.5, 'thrown right ' + right.pose.x);
  const left = run('litter-bin', 20, { side: -1.0 });
  assert.ok(left.pose.x < -1.5, 'thrown left ' + left.pose.x);
  const miss = run('litter-bin', 20, { side: 1.3 });
  assert.equal(miss.pose, null);
});

test('the same hit gives the same flight each time (deterministic)', () => {
  assert.deepEqual(run('bench', 31).trace, run('bench', 31).trace);
});

test('only light objects are knockable; the obstacles list drops them for the car', () => {
  for (const heavy of ['planter-concrete', 'utility-cabinet', 'signal-cabinet', 'bus-shelter', 'hydrant']) assert.ok(!KNOCKABLE_KINDS.includes(heavy), heavy);
  const knocks = createKnocks();
  assert.deepEqual(knocks.filter([{ x: 0, z: 0, r: 1, knock: 'a' }, { x: 1, z: 0, r: 1 }]), [{ x: 1, z: 0, r: 1 }]);
});

test('a knocked object lying in the road is knocked on again by the next car through', () => {
  const r = run('litter-bin', 20, { seconds: 6 });
  const lay = { ...r.pose };
  assert.ok(lay.rest);
  // A second pass: a car driving north straight at where the bin now lies.
  let car = { ...makeCar(lay.x, lay.z + 15, 0, 0), speed: 12 };
  for (let i = 0; i < 4 * 60; i++) car = r.knocks.step({ ...car, z: car.z - car.speed * DT }, DT);
  const now = r.knocks.pose(r.item.key);
  assert.ok(now.rest, 'at rest again');
  assert.ok(Math.hypot(now.x - lay.x, now.z - lay.z) > 2, 'it moved on from where it lay');
  assert.ok(car.speed < 12, 'the car paid a little speed for it');
  assert.equal(r.knocks.info().knocked, 1, 'still one object knocked');
});
