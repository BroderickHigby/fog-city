import test from 'node:test';
import assert from 'node:assert/strict';
import { countUp, lastTick, rideLook } from './ride-box.mjs';

test('the bar runs out with the clock, from green over gold to red', () => {
  const at = (left) => rideLook({ left, clock: 60, cents: 2000 });
  assert.deepEqual([60, 40, 29, 10, 0].map((s) => at(s).level), ['cool', 'cool', 'warm', 'hot', 'late']);
  assert.equal(at(30).share, .5);
  assert.equal(at(-4).share, 0);
  assert.equal(at(90).share, 1);
});

test('the money pops on a gain or a loss of a dollar, not as the tip runs down with the clock', () => {
  const pop = (before, cents) => rideLook({ left: 30, clock: 60, cents, before }).pop;
  assert.equal(pop(null, 2000), null);
  assert.equal(pop(2000, 1990), null);
  assert.equal(pop(2000, 2600), 'up');
  assert.equal(pop(2000, 1700), 'down');
});

test('the last ten seconds tick, a step higher every two', () => {
  assert.deepEqual([12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1, 0, -3].map(lastTick), [0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 0, 0]);
});

test('the pay counts up from the fare and ends on the exact pay', () => {
  assert.equal(countUp(1000, 2345, 0), 1000);
  assert.equal(countUp(1000, 2345, 1), 2345);
  for (let t = 0, last = 0; t <= 1; t += .1) { const v = countUp(1000, 2345, t); assert.ok(v >= last && v <= 2345); last = v; }
});
