import test from 'node:test';
import assert from 'node:assert/strict';
import { jumpRefusal, jumpTarget, secondOfDouble } from './travel.mjs';

const wp = { x: 100, z: -50, id: null, name: 'Bay Street' };
const free = { mode: 'driver', waypoint: wp };

test('in free roam with a waypoint the jump goes', () => {
  assert.equal(jumpRefusal(free), null);
});

test('a race, a challenge run or a paid fare cannot be won by jumping', () => {
  assert.equal(jumpRefusal({ ...free, raceBusy: true }), 'Not during a race');
  assert.equal(jumpRefusal({ ...free, runLive: true }), 'Not during a challenge run');
  assert.equal(jumpRefusal({ ...free, fare: { phase: 'pickup' } }), 'Finish the fare first');
  assert.equal(jumpRefusal({ ...free, fare: { phase: 'drop', tripId: 1 } }), 'Finish the fare first');
});

test('a paid or expired fare left in place blocks nothing', () => {
  assert.equal(jumpRefusal({ ...free, fare: { phase: 'complete', settled: true } }), null);
  assert.equal(jumpRefusal({ ...free, fare: { phase: 'expired' } }), null);
});

test('no waypoint, or not at the wheel (start screen, Ride Along), says what to do', () => {
  assert.equal(jumpRefusal({ ...free, waypoint: null }), 'Set a waypoint first');
  assert.equal(jumpRefusal({ ...free, mode: 'intro' }), 'Take the wheel first');
  assert.equal(jumpRefusal({ ...free, mode: 'tour' }), 'Take the wheel first');
  assert.equal(jumpRefusal({ ...free, walking: { x: 1, z: 2 } }), 'Get back in the cab first');
});

test('an activity is joined on its own start line; a plain waypoint on its street', () => {
  assert.deepEqual(jumpTarget(wp, null), { x: 100, z: -50 });
  assert.deepEqual(jumpTarget({ ...wp, id: 'jump-1' }, { start: { x: 5, z: 6, heading: 1.2 } }), { x: 5, z: 6, heading: 1.2 });
});

test('only the second click of a double-click on the same spot is held back for the jump', () => {
  const last = { t: 1000, x: 200, y: 150 };
  assert.equal(secondOfDouble(last, 1250, 202, 151), true);
  // (a click elsewhere soon after, a click on the spot later, or no click before: ordinary clicks)
  assert.equal(secondOfDouble(last, 1250, 260, 150), false);
  assert.equal(secondOfDouble(last, 1600, 200, 150), false);
  assert.equal(secondOfDouble(null, 1250, 200, 150), false);
});
