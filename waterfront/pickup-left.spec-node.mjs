import test from 'node:test';
import assert from 'node:assert/strict';
import { PICKUP_LEFT, stepPickup } from './pickup-left.mjs';

const drive = (metres, trip = 'a', near = null) => metres.map((m) => { const r = stepPickup(near, { trip, metres: m }); near = r.near; return r.left; });

test('a pickup stays while the car comes nearer, also from far away', () => {
  assert.ok(drive([3000, 2000, 900, 1100, 40, 5]).every((left) => !left));
});
test('it ends a quarter of a mile past the nearest point', () => {
  assert.deepEqual(drive([300, 60, 60 + PICKUP_LEFT, 61 + PICKUP_LEFT]), [false, false, false, true]);
  assert.deepEqual(drive([300, 301 + PICKUP_LEFT]), [false, true]);
});
test('the next booking starts anew', () => {
  const near = stepPickup(null, { trip: 'a', metres: 10 }).near;
  assert.equal(stepPickup(near, { trip: 'b', metres: 2000 }).left, false);
});
