import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { STORE_KEY, createStreetStore, formatRecord, packNumbers, parseRecord, unpackNumbers } from './store.mjs';
import { idNumber } from './blocks.mjs';

/** A localStorage stand-in; `fail` makes setItem throw (a full or blocked storage). */
function fakeStorage(seed = {}, { fail = false, failRead = false } = {}) {
  const map = new Map(Object.entries(seed));
  return {
    getItem: (k) => { if (failRead) throw new Error('blocked'); return map.has(k) ? map.get(k) : null; },
    setItem: (k, v) => { if (fail) throw new Error('QuotaExceededError'); map.set(k, String(v)); },
    removeItem: (k) => map.delete(k),
    map,
  };
}
const snap = (ids, d = {}, c = 0) => ({ nums: Float64Array.from(ids.map(idNumber)).sort(), odd: [], d, c });

test('the numbers come back as they went in', () => {
  const sorted = [0, 1, 2, 31, 32, 33, 1023, 1024, 4_000_000, 19_974_000, 19_974_001, 2 ** 40];
  assert.deepEqual(unpackNumbers(packNumbers(sorted)), sorted);
  assert.deepEqual(unpackNumbers(packNumbers([])), []);
  // (repeats, numbers out of order and anything not whole are left out)
  assert.deepEqual(unpackNumbers(packNumbers([5, 5, 3, 7.5, -1, 9])), [5, 9]);
});

test('every block of the city fits the record in well under 100 KB', () => {
  const roads = JSON.parse(readFileSync(new URL('../../public/tiles/sf/roads.json', import.meta.url), 'utf8'));
  const ids = roads.edges.map((e) => e.id);
  assert.ok(ids.every((id) => idNumber(id) >= 0), 'every id is c<digits>');
  const text = formatRecord(snap(ids, { marina: 100 }, 100));
  assert.ok(text.length < 100_000, 'the whole city takes ' + text.length + ' characters');
  assert.ok(text.length < 60_000, 'with room to spare: ' + text.length);
  const back = parseRecord(text);
  assert.deepEqual(new Set(back.ids), new Set(ids));
  assert.deepEqual(back.d, { marina: 100 });
  assert.equal(back.c, 100);
});

test('ids of another shape and the milestones told are kept', () => {
  const text = formatRecord({ nums: [12, 40], odd: ['x-9', 'w12'], d: { marina: 50, 'mission-bay': 25 }, c: 5 });
  const r = parseRecord(text);
  assert.deepEqual(r.ids, ['c12', 'c40', 'x-9', 'w12']);
  assert.deepEqual(r.d, { marina: 50, 'mission-bay': 25 });
  assert.equal(r.c, 5);
});

test('a damaged or foreign record starts fresh and never throws', () => {
  const fresh = { ids: [], d: {}, c: 0 };
  for (const bad of [null, '', 'not json', '[]', '42', '{"v":2,"n":"A"}', '{"v":1,"n":5,"d":"x","c":"y"}', '{"v":1,"x":{"a":1}}']) {
    const r = parseRecord(bad);
    assert.ok(Array.isArray(r.ids) && typeof r.d === 'object' && Number.isInteger(r.c), String(bad));
  }
  assert.deepEqual(parseRecord('{"v":2,"n":"A"}'), fresh, 'another version is not read');
  // (a record cut off in the middle keeps what came before the damage)
  const whole = packNumbers([100, 200, 300, 400]);
  const cut = parseRecord(JSON.stringify({ v: 1, n: whole.slice(0, -1) + '*' }));
  assert.deepEqual(cut.ids, ['c100', 'c200', 'c300']);
  // (milestones out of range are dropped)
  assert.deepEqual(parseRecord(JSON.stringify({ v: 1, n: '', d: { a: 25, b: 400, c: -1, e: 'x' }, c: 1000 })), { ids: [], d: { a: 25 }, c: 0 });
});

test('the store reads once, writes only what changed, and goes on without storage', () => {
  const storage = fakeStorage({ [STORE_KEY]: formatRecord(snap(['c10', 'c20'], { marina: 25 }, 1)) });
  const store = createStreetStore(storage);
  assert.equal(store.persistent(), true);
  assert.deepEqual(store.read(), { ids: ['c10', 'c20'], d: { marina: 25 }, c: 1 });
  let writes = 0;
  const set = storage.setItem;
  storage.setItem = (k, v) => { writes++; set(k, v); };
  assert.equal(store.write(snap(['c10', 'c20', 'c30'])), true);
  assert.equal(store.write(snap(['c10', 'c20', 'c30'])), true);
  assert.equal(writes, 1, 'the same text is not written twice');
  assert.deepEqual(parseRecord(storage.map.get(STORE_KEY)).ids, ['c10', 'c20', 'c30']);

  const none = createStreetStore(null);
  assert.equal(none.persistent(), false);
  assert.deepEqual(none.read().ids, []);
  assert.equal(none.write(snap(['c1'])), false, 'no storage: the count lives for the session');

  const full = createStreetStore(fakeStorage({}, { fail: true }));
  assert.equal(full.write(snap(['c1'])), false, 'a full storage is not an error');
  const blocked = createStreetStore(fakeStorage({}, { failRead: true }));
  assert.equal(blocked.persistent(), false);
  assert.deepEqual(blocked.read().ids, []);
});
