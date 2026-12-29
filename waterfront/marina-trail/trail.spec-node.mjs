import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { prepareWorld } from '../world.mjs';
import { makeMarinaTrail, TRAIL_WIDTH } from './alignment.mjs';
import { courtFrame } from '../marina-landmarks/fitness.js';
import { makeCurbs, sidewalkWidth } from '../curbs.mjs';
import { carComes, createLaneRiders, makeBikeLane, stepLaneRider } from './lane.mjs';
import { advanceRider, createRiderStates, ridePoint, riderSpeed } from './motion.mjs';

const data = (name) => readFileSync(new URL('../../public/tiles/sf/' + name, import.meta.url));
const { route, roads, world } = prepareWorld(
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

test('the Embarcadero bike lane: riders keep to its line one way, and go round to its start only out of sight', () => {
  const lane = makeBikeLane(makeCurbs(route, roads, world).segments);
  assert.ok(lane.length > 1500, `${lane.length | 0} m`);
  const riders = createLaneRiders(lane), rider = riders[3];
  assert.ok(riders.length >= 24);
  let last = { ...rider };
  for (let i = 0; i < 60 * 60; i++) {
    stepLaneRider(lane, rider, 1 / 60, { car: null, seen: true, safe: rider.cruise });
    assert.ok(Math.hypot(rider.x - last.x, rider.z - last.z) < 0.2, 'no jump');
    const p = lane.at(rider.travel);
    assert.ok(Math.hypot(p.x - rider.x, p.z - rider.z) < 0.01);
    last = { ...rider };
  }
  rider.travel = lane.length - 12;
  for (let i = 0; i < 60 * 30; i++) stepLaneRider(lane, rider, 1 / 60, { car: null, seen: true, safe: rider.cruise });
  assert.ok(rider.travel < lane.length && rider.speed < 0.2, 'waits at the end while the player looks');
  for (let i = 0; i < 60 * 30; i++) stepLaneRider(lane, rider, 1 / 60, { car: null, seen: false, safe: rider.cruise });
  assert.ok(rider.travel < 200, 'starts again');
});

test('a rider moves onto the sidewalk before the car is there, from behind and from ahead, and comes back after', () => {
  const lane = makeBikeLane(makeCurbs(route, roads, world).segments);
  for (const [from, v] of [[-45, 31], [-30, 14], [45, -22]]) {
    const rider = createLaneRiders(lane)[6], start = rider.travel + from;
    let least = Infinity;
    for (let t = 0; t < 4; t += 1 / 60) {
      const p = lane.at(start + v * t), car = { x: p.x, z: p.z, heading: p.heading, speed: v };
      stepLaneRider(lane, rider, 1 / 60, { car, seen: true, safe: rider.cruise });
      const dx = rider.x - p.x, dz = rider.z - p.z, sin = Math.sin(p.heading), cos = Math.cos(p.heading);
      if (Math.abs(dx * sin - dz * cos) < 2.8) least = Math.min(least, Math.abs(dx * cos + dz * sin));
    }
    assert.ok(least > 1.5, `car at ${v} m/s: ${least.toFixed(2)} m`);
    for (let t = 0; t < 4; t += 1 / 60) stepLaneRider(lane, rider, 1 / 60, { car: null, seen: true, safe: rider.cruise });
    assert.equal(rider.aside, 0);
  }
  const rider = createLaneRiders(lane)[6], beside = lane.at(rider.travel - 20, -3.4);
  assert.equal(carComes(rider, { ...beside, speed: 20 }), false, 'a car in its own lane passes');
  const side = -Math.sign(Math.cos(beside.heading) * (beside.x - rider.x) + Math.sin(beside.heading) * (beside.z - rider.z));
  assert.equal(carComes(rider, { ...beside, speed: 20, lateral: side * 2.6 }), true, 'a car that drifts out of its lane does not');
  assert.equal(carComes(rider, { ...beside, speed: 20, lateral: side * -2.6 }), false, 'one that drifts away does');
});
