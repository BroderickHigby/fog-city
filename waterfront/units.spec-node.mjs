import { test } from 'node:test';
import assert from 'node:assert/strict';
import { distance, miles, feet } from './units.mjs';

test('player distances read in feet, then miles, never km', () => {
  assert.equal(distance(12), '40 ft');
  assert.equal(distance(100), '330 ft');
  assert.equal(distance(161), '0.1 mi');
  assert.equal(distance(4100), '2.5 mi');
  assert.equal(distance(30000), '19 mi');
  assert.equal(distance(-5), '0 ft');
  assert.equal(miles(5200), '3.2 mi');
  assert.equal(feet(11.6), '38 ft');
  for (const m of [0, 5, 80, 400, 1500, 8000, 52000]) assert.ok(!/\bk?m\b/.test(distance(m)), distance(m));
});
