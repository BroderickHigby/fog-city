import test from 'node:test';
import assert from 'node:assert/strict';
import { jumpRefusal, jumpTarget } from './travel.mjs';

const wp = { x: 100, z: -50, id: null, name: 'Bay Street' };
const free = { mode: 'driver', waypoint: wp };

test('in free roam with a waypoint the jump goes', () => {
  assert.equal(jumpRefusal(free), null);
});

test('a race, a challenge run or a paid fare cannot be won by jumping', () => {
  assert.equal(jumpRefusal({ ...free, raceBusy: true }), 'Not during a race');
  assert.equal(jumpRefusal({ ...free, runLive: true }), 'Not during a challenge run');
  assert.equal(jumpRefusal({ ...free, fare: { tripId: 1 } }), 'Finish the fare first');
});

test('no waypoint, or not at the wheel (start screen, Ride Along), says what to do', () => {
  assert.equal(jumpRefusal({ ...free, waypoint: null }), 'Set a waypoint first');
  assert.equal(jumpRefusal({ ...free, mode: 'intro' }), 'Take the wheel first');
  assert.equal(jumpRefusal({ ...free, mode: 'tour' }), 'Take the wheel first');
});

test('an activity is joined on its own start line; a plain waypoint on its street', () => {
  assert.deepEqual(jumpTarget(wp, null), { x: 100, z: -50 });
  assert.deepEqual(jumpTarget({ ...wp, id: 'jump-1' }, { start: { x: 5, z: 6, heading: 1.2 } }), { x: 5, z: 6, heading: 1.2 });
});
