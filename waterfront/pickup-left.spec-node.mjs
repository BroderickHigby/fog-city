import test from 'node:test';
import assert from 'node:assert/strict';
import { PICKUP_LEFT, stepPickup } from './pickup-left.mjs';

const drive = (metres, onWay = false) => { let near = null; return metres.map((m) => { const r = stepPickup(near, { trip: 'a', metres: m, onWay }); near = r.near; return r.left; }); };

test('a pickup stays while the car comes nearer, also from far away', () => {
  assert.ok(drive([3000, 2000, 900, 1000, 40, 5]).every((left) => !left));
});
test('driven past: it ends soon after the stop, with room to back up', () => {
  assert.deepEqual(drive([300, 6, 6 + PICKUP_LEFT.passed, 7 + PICKUP_LEFT.passed]), [false, false, false, true]);
});
test('driven off another way: it ends a block away', () => {
  assert.deepEqual(drive([300, 300 + PICKUP_LEFT.away, 301 + PICKUP_LEFT.away]), [false, false, true]);
});
test('the drawn route may bend away from the rider first', () => {
  assert.ok(drive([200, 320, 460, 600, 300], true).every((left) => !left));
  const on = stepPickup(stepPickup(null, { trip: 'a', metres: 200, onWay: true }).near, { trip: 'a', metres: 500, onWay: true });
  assert.equal(stepPickup(on.near, { trip: 'a', metres: 640 }).left, false, 'off the route: counted from where it was left');
  assert.equal(stepPickup(on.near, { trip: 'a', metres: 651 }).left, true);
});
test('the next booking starts anew', () => {
  const near = stepPickup(null, { trip: 'a', metres: 10 }).near;
  assert.equal(stepPickup(near, { trip: 'b', metres: 2000 }).left, false);
});
