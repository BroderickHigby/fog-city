import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { prepareWorld } from '../world.mjs';
import { makeMarinaTrail, TRAIL_WIDTH } from './alignment.mjs';
import { courtFrame } from '../marina-landmarks/fitness.js';
import { sidewalkWidth } from '../curbs.mjs';
import { advanceRider, createRiderStates, ridePoint, riderSpeed } from './motion.mjs';

const data = (name) => readFileSync(new URL('../../public/tiles/sf/' + name, import.meta.url));
const { route, roads } = prepareWorld(
  data('world.colliders.bin'),
  JSON.parse(data('roads.json')),
  JSON.parse(data('boundary.json')),
);
const trail = makeMarinaTrail(route, roads);

test('the separated trail clears both the traffic lanes and the full Marina sidewalk', () => {
  assert.ok(trail.length > 3400 && trail.length < 3900);
  for (let s = 520; s <= 1400; s += 8) {
    const kerbSide = trail.at(s, -TRAIL_WIDTH / 2);
    const position = route.nearest(kerbSide.x, kerbSide.z);
    const street = route.street(position.s);
    assert.equal(street.name, 'Marina Blvd');
    assert.ok(position.d > 0, 'the route is on the bay side westbound');
    const extra =
      position.dist - street.width / 2 - sidewalkWidth(street.name, Math.sin(route.at(position.s).heading));
    assert.ok(extra > -0.15, `footway at trail station ${s} encroached by ${-extra} m`);
  }
  assert.ok(trail.at(trail.length).x < -6500, 'continues west through the Presidio');
});

test('riders stay in opposing lanes and turn gradually inside the edge', () => {
  const lane = 0.84,
    run = trail.length - 4,
    turn = Math.PI * lane;
  for (const start of [run - 1, 2 * run + turn - 1]) {
    let last = ridePoint(trail, start);
    for (let next = start + 0.05; next < start + turn + 2; next += 0.05) {
      const p = ridePoint(trail, next);
      assert.ok(Math.hypot(p.x - last.x, p.z - last.z) < 0.09);
      assert.ok(
        Math.abs(Math.atan2(Math.sin(p.heading - last.heading), Math.cos(p.heading - last.heading))) < 0.08,
      );
      assert.ok(Math.abs(p.offset) <= TRAIL_WIDTH / 2 - 0.5);
      last = p;
    }
  }
  const states = createRiderStates(trail);
  assert.equal(states.length, 26);
  assert.deepEqual(new Set(states.map((r) => r.offset)), new Set([lane, -lane]));
  assert.ok(
    states.some((r) => r.station > 590 && r.station < 640),
    'one rider appears ahead of the Marina start',
  );
});

test('cyclists slow for an obstruction in their lane and resume when it clears', () => {
  const r = { x: 0, z: 0, heading: 0, cruise: 5.4 };
  const cab = { x: 0, z: -3 };
  assert.equal(riderSpeed(r, cab, [], []), 0);
  cab.x = 9;
  assert.equal(riderSpeed(r, cab, [], []), r.cruise);
  const pedestrian = { x: 0.2, z: -2, v: 1.4, heading: 0 };
  assert.equal(riderSpeed(r, cab, [pedestrian], []), 1.4);
  pedestrian.x = 2.2;
  assert.equal(riderSpeed(r, cab, [pedestrian], []), r.cruise);
});

test('the raised pedal moves toward the front wheel in either lane and holds still at a stop', () => {
  const riders = createRiderStates(trail);
  for (const rider of [riders[2], riders[15]]) {
    rider.phase = -Math.PI / 2;
    const start = { ...rider };
    advanceRider(trail, rider, 1 / 30);
    const forward = (rider.x - start.x) * Math.sin(start.heading) - (rider.z - start.z) * Math.cos(start.heading);
    assert.ok(forward > 0);
    assert.ok(Math.cos(rider.phase) < Math.cos(start.phase), 'raised pedal travels toward local −Z');
    assert.ok(rider.roll < start.roll);
    rider.speed = 0;
    const stopped = { ...rider };
    advanceRider(trail, rider, 1);
    assert.deepEqual(rider, stopped);
  }
});

test('the path and its shoulder keep off the fitness court at Marina Green', () => {
  const f = courtFrame();
  for (let a = 0; a <= f.A; a += 0.5) for (const b of [0, f.B / 2, f.B]) {
    const [x, z] = f.at(a, b);
    let near = Infinity;
    for (let s = 0; s < trail.length; s += 0.5) { const p = trail.at(s); near = Math.min(near, Math.hypot(p.x - x, p.z - z)); }
    assert.ok(near > TRAIL_WIDTH / 2 + 0.3, `${near.toFixed(2)} m from the middle of the path`);
  }
});
