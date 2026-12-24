import test from 'node:test';
import assert from 'node:assert/strict';
import { rideLook } from './ride-box.mjs';

test('the bar runs out with the clock, from green over gold to red', () => {
  const at = (left) => rideLook({ left, clock: 60, cents: 2000 });
  assert.deepEqual([60, 40, 29, 11, 0].map((s) => at(s).level), ['cool', 'cool', 'warm', 'hot', 'late']);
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
