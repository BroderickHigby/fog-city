// How close the guided cab and traffic follow (traffic.mjs followingSpeed): the speed a car may hold
// behind the car ahead, which cars count, and a cab that closes on slower traffic without touching it.
// node --test waterfront/traffic-following.spec-node.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { followingSpeed } from './traffic.mjs';
import { makeRoute } from './route.mjs';
import { advanceCab, spawnCab, tourInput, DT } from './journey.mjs';
import { buildWorld } from '../src/sim/world.ts';

const model = { totalWidthM: 1.96, lengthM: 4.65 };
const other = (x, z, speed = 0, heading = 0) => ({ id: 'v', state: { x, z, heading, speed }, model });
const me = (speed = 12) => ({ x: 0, z: 0, heading: 0, speed }); // heading north: ahead is -z
const BUMPERS = 2.36 + model.lengthM / 2; // centre to centre with the bumpers touching

test('an empty street gives the speed asked for; a stopped car just ahead gives none', () => {
  assert.equal(followingSpeed(me(), [], 17), 17);
  assert.equal(followingSpeed(me(), [], 9), 9);
  assert.equal(followingSpeed(me(), [other(0, -(BUMPERS + 2.3))]), 0, 'inside the standing gap');
  assert.equal(followingSpeed(me(0), [other(0, -5)]), 0);
});

test('the speed allowed rises with the gap and with the leader\'s own speed, and is never over the speed asked for', () => {
  const gaps = [8, 12, 20, 30, 45, 60].map((gap) => followingSpeed(me(), [other(0, -gap)], 17));
  for (let i = 1; i < gaps.length; i++) assert.ok(gaps[i] > gaps[i - 1] || gaps[i] === 17, gaps.join(' '));
  assert.ok(gaps[1] > 0 && gaps[1] < 6 && gaps[3] > 8, gaps.join(' '));
  // Stopping from the allowed speed at 3.8 m/s² after a 0.8 s reaction ends short of the standing gap.
  for (const gap of [12, 20, 30, 45]) {
    const v = followingSpeed(me(), [other(0, -gap)], 40);
    assert.ok(v * 0.8 + v * v / (2 * 3.8) <= gap - BUMPERS - 2.4 + 1e-9, gap + ' m: ' + v);
  }
  const still = followingSpeed(me(), [other(0, -20, 0)], 17), rolling = followingSpeed(me(), [other(0, -20, 8)], 17);
  assert.ok(rolling > still + 2 && rolling <= 17);
  assert.equal(followingSpeed(me(), [other(0, -20, 8)], 5), 5);
  assert.equal(Math.min(...[other(0, -30), other(0, -12)].map((v) => followingSpeed(me(), [v]))), followingSpeed(me(), [other(0, -30), other(0, -12)]), 'the nearest car decides');
});

test('cars behind, in the next lane, far ahead or coming the other way do not slow the cab', () => {
  for (const [name, v] of Object.entries({
    behind: other(0, 12),
    'next lane': other(3.5, -12),
    'far ahead': other(0, -90),
    oncoming: other(-3.5, -30, 12, Math.PI),
    'parked across the street': other(-6, -15, 0, Math.PI / 2),
  })) assert.equal(followingSpeed(me(), [v], 17), 17, name);
  // (a quick cab looks further ahead than a slow one)
  assert.ok(followingSpeed(me(30), [other(0, -100)], 40) < 40);
});

test('a car crossing the cab\'s path slows it only while the two would meet', () => {
  // 14 m ahead, 5 m to the left, driving east across the lane at 5 m/s: it is in the lane as the cab arrives.
  const crossing = followingSpeed(me(12), [other(-5, -14, 5, Math.PI / 2)], 17);
  assert.ok(crossing < 12 && crossing > 0, String(crossing));
  assert.equal(followingSpeed(me(12), [other(5, -14, 5, Math.PI / 2)], 17), 17, 'already across and driving away');
  assert.equal(followingSpeed(me(12), [other(-40, -14, 5, Math.PI / 2)], 17), 17, 'it reaches the lane long after the cab has passed');
  assert.equal(followingSpeed(me(12), [other(-5, 14, 5, Math.PI / 2)], 17), 17, 'crossing behind');
});

test('the guided cab closes on slower traffic, settles to its speed and stops behind it when it stops, never touching', () => {
  const route = makeRoute({ edges: [{ oneway: true, lanes: 1, width: 5, points: [[0, 0], [0, -900]] }], districts: [] });
  const flat = buildWorld([]);
  let car = { ...spawnCab(flat, route, 30), speed: 16 };
  const lead = { id: 'lead', state: { ...route.at(75, route.lane(75)), speed: 7 }, model };
  let closest = Infinity;
  const drive = (seconds) => {
    for (let i = 0; i < seconds * 60; i++) {
      const pos = route.nearest(car.x, car.z);
      car = advanceCab(flat, car, tourInput(route, car, pos, null, followingSpeed(car, [lead], 16)));
      lead.state.z -= lead.state.speed * DT;
      closest = Math.min(closest, car.z - lead.state.z);
    }
  };
  drive(20);
  assert.ok(Math.abs(car.speed - 7) < 0.6, 'matched the leader: ' + car.speed);
  const cruisingGap = car.z - lead.state.z;
  assert.ok(cruisingGap > BUMPERS + 2 && cruisingGap < 25, 'following at ' + cruisingGap.toFixed(1) + ' m');
  // The leader brakes to a stop at 4 m/s².
  for (let i = 0; i < 60 * 8; i++) {
    lead.state.speed = Math.max(0, lead.state.speed - 4 * DT);
    drive(1 / 60);
  }
  assert.ok(Math.abs(car.speed) < 0.2, 'stopped: ' + car.speed);
  assert.ok(closest > BUMPERS + 0.5, 'never nearer than ' + (closest - BUMPERS).toFixed(2) + ' m bumper to bumper');
  assert.ok(car.z - lead.state.z < BUMPERS + 6, 'and it queues close behind, not a block back: ' + (car.z - lead.state.z).toFixed(1));
});
