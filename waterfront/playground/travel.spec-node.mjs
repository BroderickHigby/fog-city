import test from 'node:test';
import assert from 'node:assert/strict';
import { cardAllowed, jumpRefusal, jumpTarget, startRefusal } from './travel.mjs';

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
  assert.equal(jumpRefusal({ ...free, riding: 'tram' }), 'Get off the tram first');
  assert.equal(jumpRefusal({ ...free, riding: 'car' }), 'Get back in the cab first');
});

test('an activity is joined on its own start line; a plain waypoint on its street', () => {
  assert.deepEqual(jumpTarget(wp, null), { x: 100, z: -50 });
  assert.deepEqual(jumpTarget({ ...wp, id: 'jump-1' }, { start: { x: 5, z: 6, heading: 1.2 } }), { x: 5, z: 6, heading: 1.2 });
});


test('a marker shows its card in free roam, and again after a paid or expired fare', () => {
  const g = { car: { x: 0, z: 0 }, mode: 'driver' };
  assert.equal(cardAllowed(g), true);
  assert.equal(cardAllowed({ ...g, fare: { phase: 'complete', settled: true } }), true);
  assert.equal(cardAllowed({ ...g, fare: { phase: 'expired' } }), true);
});

test('no card during a fare under way, a race, a menu, or away from the wheel', () => {
  const g = { car: { x: 0, z: 0 }, mode: 'driver' };
  assert.equal(cardAllowed({ ...g, fare: { phase: 'pickup' } }), false);
  assert.equal(cardAllowed({ ...g, fare: { phase: 'drop' } }), false);
  assert.equal(cardAllowed({ ...g, raceBusy: true }), false);
  assert.equal(cardAllowed({ ...g, menuOpen: true }), false);
  assert.equal(cardAllowed({ ...g, mode: 'tour' }), false);
  assert.equal(cardAllowed({ ...g, car: null }), false);
});

test('the map\'s "Start now" is refused where "Jump there" is, with no waypoint needed', () => {
  assert.equal(startRefusal({ mode: 'driver' }), null);
  assert.equal(startRefusal({ mode: 'intro' }), 'Take the wheel first');
  assert.equal(startRefusal({ mode: 'driver', fare: { phase: 'drop' } }), 'Finish the fare first');
  assert.equal(startRefusal({ mode: 'driver', raceBusy: true }), 'Not during a race');
  assert.equal(startRefusal({ mode: 'driver', runLive: true }), 'Not during a challenge run');
  assert.equal(startRefusal({ mode: 'driver', fare: { phase: 'complete' } }), null);
});
