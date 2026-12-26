// LC_ALL=C node --test waterfront/race/opening-prize.spec-node.mjs
// The opening race's $1,000 pays once per player (owner decision of 2026-12-23): a reload or a second
// run pays the purse by place. Old saves with a finished opening race count as paid.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createOpeningPrize, openingPrizePaid, openingHint, OPENING_PRIZE_KEY, OPENING_FIRST_PURSE_CENTS } from './opening-prize.mjs';
import { settleFinish } from './settle.mjs';
import { PURSE, purseFor } from './field.mjs';
import { OPENING_REWARD_CENTS } from './state.mjs';
import { createStore, STORE_KEY } from '../sticky/store.mjs';
import { OPENING_RECORD } from '../sticky/board.mjs';
import { createTaximeter } from '../taximeter.mjs';
import { memoryStorage } from '../progress/test-helpers.mjs';

const field = (playerAt) => { const o = ['race:dax', 'race:b', 'race:c', 'race:d', 'race:e', 'race:f', 'race:g']; o.splice(playerAt - 1, 0, 'player'); return o; };
const line = { how: 'line', winner: 'race:dax', deltaCents: OPENING_REWARD_CENTS };

/** One page: an opening race to the line at `place`, paid the way race/index.js 'finish' pays it. */
async function openingRace(storage, meter, session, place) {
  const prize = createOpeningPrize(storage);
  const s = settleFinish({ event: line, order: field(place), openingRun: true, moneyId: 'race:' + session + ':1:leg1', openingPaid: prize.paid(true) });
  const award = s.reward ?? s.purse;
  if (award) await meter.adjust(award.id, award.cents);
  if (s.reward) prize.pay();
  return s;
}

test('the first opening race pays $1,000 at any place; a reload and a second run pay the purse by place', async () => {
  const storage = memoryStorage();
  const meter = createTaximeter(storage);
  const first = await openingRace(storage, meter, 'aaaa', 8);
  assert.equal(first.rewardCents, OPENING_REWARD_CENTS, 'last place still earns the $1,000 the first time');
  assert.equal(meter.read().cents, 100000);
  assert.equal(openingPrizePaid(storage), true, 'kept in storage');
  // (a reload: a new session id, so a new money id; before, this paid the $1,000 again)
  const again = await openingRace(storage, createTaximeter(storage), 'bbbb', 2);
  assert.equal(again.rewardCents, 0);
  assert.equal(again.reward, null);
  assert.deepEqual(again.purse, { id: 'race:bbbb:1:purse', cents: purseFor(2) });
  assert.equal(createTaximeter(storage).read().cents, 100000 + purseFor(2));
  const fifth = await openingRace(storage, createTaximeter(storage), 'cccc', 5);
  assert.equal(fifth.purse, null, '5th and lower earn nothing, as in other races');
  assert.equal(createTaximeter(storage).read().cents, 100000 + purseFor(2));
});

test('a later opening race that is not finished pays nothing, and the stake is never part of it', () => {
  for (const how of ['time', 'forfeit']) {
    const s = settleFinish({ event: { how, deltaCents: 0 }, order: field(1), openingRun: true, moneyId: 'race:s:1:leg1', openingPaid: true });
    assert.equal(s.reward, null);
    assert.equal(s.purse, null);
    assert.equal(s.stake, null);
  }
  const won = settleFinish({ event: { ...line, winner: 'player' }, order: field(1), openingRun: true, moneyId: 'race:s:1:leg1', openingPaid: true });
  assert.equal(won.stake, null, 'the opening race has no Dax stake');
  assert.deepEqual(won.purse, { id: 'race:s:1:purse', cents: PURSE[0] });
});

test('started again without pay ("Race again" in the ten-minute loop), it pays neither the prize nor a purse', () => {
  for (const openingPaid of [false, true]) {
    const s = settleFinish({ event: { ...line, winner: 'player' }, order: field(1), openingRun: true, openingPays: false, openingPaid, moneyId: 'race:s:2:leg1' });
    assert.equal(s.position, 1);
    assert.equal(s.reward, null);
    assert.equal(s.purse, null);
    assert.equal(s.stake, null);
  }
});

test('a save from before the prize was kept: a finished opening race in the sticky record counts as paid', () => {
  const storage = memoryStorage();
  assert.equal(openingPrizePaid(storage), false);
  createStore(storage).opening(129.8, 8);
  assert.equal(JSON.parse(storage.getItem(STORE_KEY))[OPENING_RECORD.id].runs, 1);
  assert.equal(openingPrizePaid(storage), true);
  assert.equal(openingPrizePaid(memoryStorage({ [STORE_KEY]: JSON.stringify({ [OPENING_RECORD.id]: { runs: 0, best: null } }) })), false);
  assert.equal(openingPrizePaid(memoryStorage({ [OPENING_PRIZE_KEY]: '{broken' })), false, 'a broken record is a first visit');
});

test('another tab that paid the prize counts at the finish; a blocked storage keeps the prize for the page', () => {
  const storage = memoryStorage();
  const tab = createOpeningPrize(storage);
  createOpeningPrize(storage).pay();
  assert.equal(tab.paid(), false, 'the HUD reads the page copy');
  assert.equal(tab.paid(true), true, 'the finish reads the storage again');
  const blocked = { getItem() { throw new Error('SecurityError'); }, setItem() { throw new Error('SecurityError'); } };
  const page = createOpeningPrize(blocked);
  assert.equal(page.paid(true), false);
  page.pay();
  assert.equal(page.paid(), true);
  const full = memoryStorage({}, { failWrites: true });
  const kept = createOpeningPrize(full);
  kept.pay();
  assert.equal(kept.paid(true), true);
  assert.equal(openingPrizePaid(full), false, 'nothing was saved: the next page pays it again');
  assert.equal(createOpeningPrize(null).paid(true), false);
});

test('the menu line says what the opening race pays now', () => {
  assert.equal(OPENING_FIRST_PURSE_CENTS, PURSE[0], 'the menu line copies field.mjs PURSE[0]');
  assert.equal(openingHint(false), 'Earn $1,000');
  assert.equal(openingHint(true), '1st pays $500');
});
