import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { raceLevel } from '../race/ladder.mjs';
import { settleFinish } from '../race/settle.mjs';
import { purseFor } from '../race/field.mjs';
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

test('the daily race is run for the $1,000 against Dax and the purse on a ladder course too', () => {
  const event = { winner: 'dax', how: 'line', deltaCents: -100000 }, order = ['race:dax', 'race:juno', 'race:wes', 'player'];
  const level = raceLevel({ level: 4 }, true);
  assert.equal(level, 0);
  assert.equal(raceLevel({ level: 4 }), 4);
  assert.equal(raceLevel({}), 0);
  const s = settleFinish({ event, order, openingRun: false, rematch: null, moneyId: 'm', level });
  assert.equal(s.stake.cents, -100000);
  assert.equal(s.purseCents, purseFor(4));
  assert.equal(s.prizeCents, undefined);
  // (the shift asks for it)
  assert.match(fs.readFileSync(new URL('./index.js', import.meta.url), 'utf8'), /race\.test\(\{ course: shift\.race\.course, stake: 'dax' \}\)/);
});
