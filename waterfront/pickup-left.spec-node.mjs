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
// The car on a straight street with the stop at 0: from -60 m at `mph`, and from `brakeAt` (m past the stop) on it brakes at 30 m/s2, as the
// game's cars do. How long after the stop the pickup ends (s), or null.
const past = (mph, { brakeAt = Infinity, onWay = false } = {}) => {
  const dt = 1 / 60; let near = null, s = -60, v = mph / 2.23694, t = 0;
  for (let i = 0; i < 60 * 12; i++) {
    if (s > brakeAt) v = Math.max(0, v - 30 * dt);
    s += v * dt; if (s > 0) t += dt;
    const r = stepPickup(near, { trip: 'a', metres: Math.hypot(s, 3), speed: v, dt, onWay: onWay && s > 0 }); near = r.near;
    if (r.left) return t;
  }
  return null;
};
test('driven past without braking: it is gone within two seconds of the stop, at every speed of a street (issue 491)', () => {
  for (const mph of [22, 30, 45, 60, 97]) { const t = past(mph); assert.ok(t !== null && t <= 2, mph + ' mph: ' + t); }
});
test('a late braker keeps their rider, and so does one who creeps past to look for them', () => {
  for (const [mph, brakeAt] of [[40, 4], [60, 8], [97, 5]]) assert.equal(past(mph, { brakeAt }), null, mph + ' mph');
  assert.equal(past(12), null, 'at 12 mph: twelve seconds later they are still booked');
});
test('the drawn route goes past the rider first, on the other side of a wide street: they stay booked', () => {
  assert.equal(past(45, { onWay: true }), null);
});
