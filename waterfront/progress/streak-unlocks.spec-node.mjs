// The streak's rewards reach the garage (playthrough scenario progress-streak-unlock, 2026-12-14): the
// daily streak (waterfront/daily) writes an unlock record per reward to `fog-city-unlocks.v1`, and the
// progress store grants it on load. A record with an id that the catalog does not have was dropped.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createProgressStore, readUnlocks, UNLOCKS_KEY } from './store.mjs';
import { itemOf } from './catalog.mjs';
import { REWARDS, appendUnlock } from '../daily/streak.mjs';
import { memoryStorage } from './test-helpers.mjs';

test('every streak reward unlocks a catalog item, the one its toast names', () => {
  for (const r of REWARDS) {
    const item = itemOf(r.unlock.kind, r.unlock.id);
    assert.ok(item, `${r.days} days: ${r.unlock.kind} "${r.unlock.id}" is not in the catalog`);
    assert.ok(r.name.toLowerCase().startsWith(item.name.toLowerCase()), `${r.days} days: the toast says "${r.name}", the item is "${item.name}"`);
  }
});

test('a streak record, as the daily writes it, is owned in the garage after the next load', () => {
  const storage = memoryStorage();
  let text = null;
  for (const r of REWARDS) text = JSON.stringify(appendUnlock(text, { ...r.unlock, source: 'streak', days: r.days, at: 0 }));
  storage.setItem(UNLOCKS_KEY, text);
  const d = createProgressStore(storage, { warn: () => {} }).get();
  for (const r of REWARDS) {
    assert.ok(d.owned[r.unlock.kind].includes(r.unlock.id), `${r.days} days: ${r.unlock.id} not owned`);
    assert.equal(d.grants[r.unlock.kind + ':' + r.unlock.id], 'streak');
  }
});

test('the records that older builds wrote (streak-* ids) are read as the catalog items', () => {
  const old = { version: 1, unlocks: [
    { kind: 'paint', id: 'streak-fog-grey', source: 'streak' }, { kind: 'horn', id: 'streak-foghorn', source: 'streak' },
    { kind: 'paint', id: 'streak-bridge-orange', source: 'streak' }, { kind: 'horn', id: 'streak-cable-car-bell', source: 'streak' },
    { kind: 'paint', id: 'no-such-paint', source: 'x' }] };
  assert.deepEqual(readUnlocks(JSON.stringify(old)).map((u) => u.kind + ':' + u.id),
    ['paint:fog-grey', 'horn:foghorn', 'paint:international-orange', 'horn:cable-bell']);
  const storage = memoryStorage();
  storage.setItem(UNLOCKS_KEY, JSON.stringify(old));
  const d = createProgressStore(storage, { warn: () => {} }).get();
  assert.ok(d.owned.paint.includes('fog-grey') && d.owned.paint.includes('international-orange'));
  assert.ok(d.owned.horn.includes('foghorn') && d.owned.horn.includes('cable-bell'));
});
