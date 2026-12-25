// Run: node --test waterfront/street-fixes/tree-seats.spec-node.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { createTreeSeats, SEAT_REACH_M } from './tree-seats.mjs';

const row = (id, x) => [id, x, 0];

test('a tree planted before its sidewalk gets its height, two a frame, and one planting', () => {
  let asked = 0;
  const seats = createTreeSeats(() => { asked++; return 0.385; }, () => 0), trees = [10, 20, 30, 40, 50].map((x) => row('t' + x, x));
  assert.equal(seats.height(10, 0), 0);
  seats.planted(trees, 0, 0);
  assert.deepEqual([seats.step(0, 0), seats.step(0, 0)], [false, false]);
  assert.equal(asked, 4);
  assert.equal(seats.step(0, 0), true, 'the last one asks for a planting');
  assert(trees.every((t) => seats.height(t[1], 0) === 0.385));
  seats.planted(trees, 0, 0);
  assert.equal(seats.step(0, 0), false);
  assert.equal(asked, 5, 'a known height is not worked out again');
});

test('trees farther on are known before the cab is there, without a planting of their own', () => {
  const seats = createTreeSeats(() => 0.385, () => 0), far = SEAT_REACH_M - 20, out = SEAT_REACH_M + 20;
  seats.planted([row('a', far), row('b', out)], 0, 0);
  assert.equal(seats.step(0, 0), false);
  assert.equal(seats.height(far, 0), 0.385);
  assert.equal(seats.height(out, 0), 0);
});

test('a tree on bare ground asks for nothing', () => {
  const seats = createTreeSeats(() => 0, () => 0);
  seats.planted([row('a', 5)], 0, 0);
  assert.equal(seats.step(0, 0), false);
});

test('a tree whose sidewalk is drawn after its planting, but before its turn, is planted again', () => {
  let drawn = 0;
  const seats = createTreeSeats(() => 0.385, () => drawn), trees = [row('a', 10)];
  assert.equal(seats.height(10, 0), 0);
  seats.planted(trees, 0, 0);
  drawn = 0.385;
  assert.equal(seats.step(0, 0), true);
  assert.equal(seats.height(10, 0), 0.385);
});
