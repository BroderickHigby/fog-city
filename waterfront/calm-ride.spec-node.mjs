import assert from 'node:assert/strict';
import test from 'node:test';
import { CALM, calmCruise } from './calm-ride.mjs';

test('the calm ride: the legs set the pace up to the easy one, and the car rolls to a stop at the passenger', () => {
  assert.equal(calmCruise(30, 2000), CALM.easy); // (hard legs: still a cooldown)
  assert.equal(calmCruise(8, 2000), 8); // (easy legs: their own speed)
  assert.equal(calmCruise(30, CALM.margin), 0); // (at the stop: standing)
  assert.equal(calmCruise(30, -5), 0); // (past it: standing, not backing)
  // (from the easy pace it slows over about CALM.easy² / 2a m: 34 m at 2.5 m/s²)
  const from = CALM.easy ** 2 / (2 * CALM.decel) + CALM.margin;
  assert.ok(Math.abs(calmCruise(30, from) - CALM.easy) < 1e-9);
  assert.ok(calmCruise(30, from / 2) < CALM.easy && calmCruise(30, from / 2) > 0);
});
