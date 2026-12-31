// What a race pays at the line (settle.mjs, used by race/index.js 'finish').
import test from 'node:test';
import assert from 'node:assert/strict';
import { settleFinish } from './settle.mjs';
import { PURSE } from './field.mjs';

const id = 'race:s1:7:leg1';
const field = (playerAt) => { const o = ['race:dax', 'race:b', 'race:c', 'race:d']; o.splice(playerAt - 1, 0, 'player'); return o; };

test('a win pays the stake back on the race id and the first-place purse on its own id', () => {
  const s = settleFinish({ event: { how: 'line', winner: 'player', deltaCents: 1000 }, order: field(1), moneyId: id });
  assert.equal(s.position, 1);
  assert.equal(s.won, true);
  assert.deepEqual(s.stake, { id, cents: 1000 });
  assert.deepEqual(s.purse, { id: 'race:s1:7:purse', cents: PURSE[0] });
  assert.notEqual(s.purse.id, s.stake.id, 'stake and purse are separate payments, so neither replaces the other');
});

test('the purse goes by position: 2nd to 4th are paid on a falling scale, 5th and lower get nothing', () => {
  const paid = [1, 2, 3, 4, 5].map((p) => settleFinish({ event: { how: 'line', winner: 'race:dax', deltaCents: -1000 }, order: field(p), moneyId: id }));
  assert.deepEqual(paid.map((s) => s.position), [1, 2, 3, 4, 5]);
  assert.deepEqual(paid.map((s) => s.purseCents), [50000, 25000, 10000, 5000, 0]);
  assert.equal(paid[4].purse, null, 'no zero-cent payment is sent');
  for (const s of paid) assert.deepEqual(s.stake, { id, cents: -1000 }, 'the lost stake is still settled');
});

test('leaving a race costs nothing and earns no purse, even from the front', () => {
  const s = settleFinish({ event: { how: 'forfeit', winner: 'race:dax', deltaCents: -1000 }, order: field(1), moneyId: id });
  assert.equal(s.won, false);
  assert.equal(s.purse, null);
  assert.equal(s.stake, null);
});

test('a rematch moves no money: no stake, no purse; it is won by finishing ahead of the rival', () => {
  const ahead = settleFinish({ event: { how: 'line', winner: 'race:b', deltaCents: -1000 }, order: ['race:b', 'player', 'race:dax'], rematch: { rival: 'dax' }, moneyId: id });
  assert.equal(ahead.stake, null);
  assert.equal(ahead.purse, null);
  assert.equal(ahead.won, true, 'second overall but ahead of Dax wins the rematch');
  assert.deepEqual(ahead.rematch, { rival: 'dax', won: true });
  const behind = settleFinish({ event: { how: 'line', winner: 'player', deltaCents: 1000 }, order: ['race:dax', 'player'], rematch: { rival: 'dax' }, moneyId: id });
  assert.equal(behind.won, false, 'behind the rival loses the rematch');
  assert.equal(behind.stake, null);
  const forfeit = settleFinish({ event: { how: 'forfeit', winner: 'player', deltaCents: 0 }, order: ['player', 'race:dax'], rematch: { rival: 'dax' }, moneyId: id });
  assert.equal(forfeit.won, false, 'a forfeited rematch is lost even from the front');
});

test('a guided finish credits just one transaction per race, never a stake or place purse', () => {
  for (const place of [1, 2, 5]) {
    const args = { order: field(place), moneyId: id, openingRun: true };
    const paid = settleFinish({ ...args, event: { winner: place === 1 ? 'player' : 'dax', how: 'line', deltaCents: 100_000 } });
    assert.equal(paid.stake, null);
    assert.equal(paid.purse, null);
    assert.deepEqual(paid.reward, { id: 'race:s1:7:finish', cents: 100_000 });
    for (const how of ['forfeit', 'time']) {
      const none = settleFinish({ ...args, event: { how, deltaCents: 0 } });
      assert.equal(none.reward, null);
      assert.equal(none.purse, null);
      assert.equal(none.stake, null);
    }
  }
});

test('an opening race started again without pay credits nothing, and still has its place', () => {
  const s = settleFinish({ event: { winner: 'dax', how: 'line', deltaCents: 100_000 }, order: field(2), moneyId: id, openingRun: true, openingPays: false });
  assert.equal(s.position, 2);
  assert.equal(s.rewardCents, 0);
  assert.equal(s.reward, null);
  assert.equal(s.stake, null);
});

test('a field cut for a slow computer pays as a full field: the place stretched over 24 cars, the winner still first', () => {
  const ten = (p) => { const o = Array.from({ length: 9 }, (_, i) => 'race:r' + i); o.splice(p - 1, 0, 'player'); return o; };
  const pay = (p, cut) => settleFinish({ event: { how: 'line', winner: p === 1 ? 'player' : 'race:r0', deltaCents: 0 }, order: ten(p), moneyId: id, cut }).purseCents;
  assert.equal(pay(1, true), PURSE[0], 'first of ten is first');
  assert.equal(pay(2, true), PURSE[3], '2nd of 10 pays as 4th of 24');
  assert.equal(pay(3, true), 0, '3rd of 10 pays as 6th of 24: nothing');
  assert.equal(pay(2, false), PURSE[1], 'a field that was not cut pays by its own places');
  const s = settleFinish({ event: { how: 'line', winner: 'race:r0', deltaCents: 0 }, order: ten(2), moneyId: id, cut: true });
  assert.equal(s.position, 2, 'the place shown is the true one');
});
