import test from 'node:test';
import assert from 'node:assert/strict';
import { STAKE_WARNING, stakeText, settledStake } from './stake.mjs';

test('the start card says the race carries the $1,000 Dax stake', () => {
  assert.match(STAKE_WARNING, /Dax/);
  assert.match(STAKE_WARNING, /\$1,000/);
});

test('the end card shows the stake as its own line', () => {
  assert.equal(stakeText(-100000), 'Race vs Dax: -$1,000');
  assert.equal(stakeText(100000), 'Race vs Dax: +$1,000');
  assert.equal(stakeText(0), null);
  assert.equal(stakeText(undefined), null);
});

test('the stake comes from the race as it settled', () => {
  assert.equal(settledStake({ deltaCents: -100000 }), -100000);
  assert.equal(settledStake({ deltaCents: 100000 }), 100000);
  assert.equal(settledStake({}), 0);
  assert.equal(settledStake(null), 0);
});
