import test from 'node:test';
import assert from 'node:assert/strict';
import { cardAllowed, fareLeads, jumpTarget } from './travel.mjs';

test('the newest choice leads: a fare taken after the point does, the one that was on board when it was set does not', () => {
  assert.equal(fareLeads(null), false);
  assert.equal(fareLeads({ phase: 'pickup', tripId: 7 }), true);
  assert.equal(fareLeads({ phase: 'drop', tripId: 7 }, 7), false);
  assert.equal(fareLeads({ phase: 'pickup', tripId: 8 }, 7), true);
  // (a paid or expired fare left in place leads nobody)
  assert.equal(fareLeads({ phase: 'complete', tripId: 7 }), false);
  assert.equal(fareLeads({ phase: 'expired', tripId: 7 }), false);
});

test('an activity is joined on its own start line; a plain waypoint on its street', () => {
  const wp = { x: 100, z: -50, id: null, name: 'Bay Street' };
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
