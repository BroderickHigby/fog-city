// ride-along.mjs: what may hold the game's driver still (a stand of 2 minutes without such a reason fails the ride).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mayStand } from './ride-along.mjs';

const at = (fare, more = {}) => ({ mode: 'tour', waitingFor: null, fare: { phase: null, passenger: null, ...fare }, ...more });

test('a light, the stop, a rider getting in or out, a fare being let out, or the player at the wheel hold the taxi', () => {
  assert.equal(mayStand(at({ phase: 'drop', passenger: 'boarded' }, { waitingFor: 'signal' }), false), true);
  assert.equal(mayStand(at({ phase: 'pickup' }), true), true);
  for (const passenger of ['boarding', 'exiting', 'alighting', 'walking-off']) assert.equal(mayStand(at({ phase: 'drop', passenger }), false), true, passenger);
  assert.equal(mayStand(at({ phase: 'complete', passenger: 'boarded' }), false), true);
  assert.equal(mayStand(at({ phase: 'drop' }, { mode: 'driver' }), false), true);
});

test('a rider aboard away from the stop, and no fare at all, are no reason to stand', () => {
  assert.equal(mayStand(at({ phase: 'drop', passenger: 'boarded' }), false), false);
  assert.equal(mayStand(at({ phase: null }), false), false);
  assert.equal(mayStand(at({ phase: undefined }), false), false);
});
