// LC_ALL=C node --test waterfront/race/race-traffic.spec-node.mjs
// Race Dax M4 (rest), race plan 2.6: traffic stays on the course in a race (thinned), the start and the
// one-lane pinch are kept clear, and traffic gives way to the racing cars.
import assert from 'node:assert/strict';
import test from 'node:test';
import { leavesForRace, yieldToRacers, RACE_TRAFFIC } from './race-traffic.mjs';

const north = { start: 36, finish: 5954, north: true };
const cars = Array.from({ length: 200 }, (_, i) => ({ id: 'traffic-' + i }));

test('about half the cars on the course stay in a race; the same half each time', () => {
  const left = cars.filter((v) => leavesForRace(v, { s: 1200, dist: 4 }, north)).length;
  assert.ok(left > 70 && left < 130, 'left ' + left);
  assert.deepEqual(cars.map((v) => leavesForRace(v, { s: 1200, dist: 4 }, north)), cars.map((v) => leavesForRace(v, { s: 1200, dist: 4 }, north)));
});

test('the grid, the first 150 m and the north pinch are clear; far from the course nothing moves', () => {
  for (const s of [north.start - 30, north.start + 100, 2000, 2250]) assert.ok(cars.every((v) => leavesForRace(v, { s, dist: 3 }, north)), 'clear at ' + s);
  assert.ok(cars.every((v) => !leavesForRace(v, { s: 1200, dist: RACE_TRAFFIC.near + 5 }, north)));
  assert.ok(cars.every((v) => !leavesForRace(v, { s: north.finish + 200, dist: 2 }, north)));
  // (on another course there is no pinch)
  assert.ok(cars.some((v) => !leavesForRace(v, { s: 2100, dist: 3 }, { ...north, north: false })));
});

test('traffic gives way to the racers: the wrapped update passes them as cars to yield to', () => {
  const seen = [];
  const traffic = { update: (c, p, t, people, others = []) => seen.push(others) };
  yieldToRacers(traffic, () => [{ x: 1, z: 2 }]);
  yieldToRacers(traffic, () => [{ x: 9, z: 9 }]); // (once only)
  traffic.update([], { x: 0, z: 0 }, 5, []);
  assert.deepEqual(seen, [[{ x: 1, z: 2 }]]);
});
