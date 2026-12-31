// The robot that rides with a smart trainer (scenarios/trainer-ride.mjs): when a car stands in a race, and what counts as lying under the ride card.
import test from 'node:test';
import assert from 'node:assert/strict';
import { longestStand, underCard } from './scenarios/trainer-ride.mjs';

test('a car stands when it gains no ground in the race; on the grid it only waits', () => {
  const row = (phase, s) => ({ phase, s }), grid = Array.from({ length: 60 }, () => row('countdown', 0));
  assert.equal(longestStand([]), 0);
  assert.equal(longestStand(grid), 0);
  assert.equal(longestStand([...grid, ...Array.from({ length: 30 }, (_, k) => row('racing', k * 40))]), 0);
  // (it stops for eight seconds, creeps on by four metres, which is no ground, and goes on)
  assert.equal(longestStand([row('racing', 100), ...Array.from({ length: 8 }, () => row('racing', 102)), row('racing', 104), row('racing', 140)]), 9);
  assert.equal(longestStand([row('racing', 100), row('racing', 100), row('banner', 100), row('racing', 100)]), 1);
});

test('what lies on the ride card counts from the second look on', () => {
  // (as measured on December 31 in a window of 1280 x 720, before and after the repair)
  const card = (box) => ({ name: '#trainer-hud', box }), result = (bottom) => ({ name: '#race-card', box: [942, 74, 1262, bottom] }), meter = { name: '#meter', box: [1128, 624, 1256, 696] };
  const before = [card([934, 322, 1256, 578]), result(551), meter], after = [card([1002, 441, 1256, 578]), result(420), meter];
  assert.deepEqual(underCard([before, before, after]), { '#race-card': 2 });
  assert.deepEqual(underCard([before, after, after]), {}, 'one look: a card that is just on its way');
  assert.deepEqual(underCard([[result(551), meter], [result(551), { name: '#race-back', box: [959, 504, 1248, 537] }]]), {}, 'without a trainer');
});
