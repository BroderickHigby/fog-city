// The relics' save record: it keeps finds and paid bonuses, survives a broken record and a missing storage.
import assert from 'node:assert/strict';
import test from 'node:test';
import { KEY, createRelicStore, parse } from './store.mjs';

function memory(seed = {}) {
  const m = new Map(Object.entries(seed));
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)); }, m };
}

test('the key is the versioned one', () => assert.equal(KEY, 'fog-city-relics.v1'));

test('a find is saved with its time and is found again after a reload', () => {
  const storage = memory();
  let t = 1000;
  const a = createRelicStore(storage, { now: () => t });
  assert.equal(a.count(), 0);
  assert.equal(a.add('tag-cloud'), true);
  t = 2000;
  assert.equal(a.add('tag-cloud'), false, 'a second find of the same relic is nothing');
  assert.equal(a.add('pickaxe'), true);
  assert.deepEqual(JSON.parse(storage.m.get(KEY)), { v: 1, found: { 'tag-cloud': 1000, pickaxe: 2000 }, bonus: {} });
  const b = createRelicStore(storage, { now: () => 9 });
  assert.equal(b.count(), 2);
  assert.ok(b.has('tag-cloud') && b.has('pickaxe') && !b.has('runway'));
  assert.equal(b.at('tag-cloud'), 1000); assert.equal(b.at('runway'), 0);
  assert.deepEqual(b.ids(), ['tag-cloud', 'pickaxe']);
});

test('a bonus is marked paid once', () => {
  const storage = memory();
  const a = createRelicStore(storage, { now: () => 5 });
  assert.equal(a.bonusPaid('ai'), false);
  assert.equal(a.payBonus('ai'), true);
  assert.equal(a.payBonus('ai'), false);
  assert.equal(a.payBonus('all'), true);
  const b = createRelicStore(storage);
  assert.ok(b.bonusPaid('ai') && b.bonusPaid('all') && !b.bonusPaid('web2'));
});

test('the radar is explained once', () => {
  const storage = memory();
  const a = createRelicStore(storage);
  assert.equal(a.met(), false);
  a.setMet(); a.setMet();
  assert.equal(a.info().saves, 1);
  assert.equal(createRelicStore(storage).met(), true);
});

test('a broken or foreign record starts an empty collection and never throws', () => {
  for (const text of ['', 'not json', '[]', 'null', '{"v":2,"found":{"x":1}}', '{"v":1,"found":[1,2]}', '{"v":1,"found":"x","bonus":7}', '{"v":1}']) {
    const s = createRelicStore(memory({ [KEY]: text }));
    assert.equal(s.count(), 0, text);
    assert.equal(s.add('pickaxe'), true);
  }
  const odd = parse('{"v":1,"found":{"a":"soon","b":-4,"c":12},"bonus":{"ai":null}}');
  assert.deepEqual([...odd.found], [['a', 0], ['b', 0], ['c', 12]], 'an odd time is kept as found, time unknown');
  assert.deepEqual([...odd.bonus], [['ai', 0]]);
});

test('ids this version of the game does not know are left out of the count, but kept in the record', () => {
  const storage = memory({ [KEY]: JSON.stringify({ v: 1, found: { pickaxe: 5, 'gone-relic': 6 }, bonus: {} }) });
  const s = createRelicStore(storage, { known: (id) => id === 'pickaxe' || id === 'runway' });
  assert.equal(s.count(), 1);
  assert.ok(!s.has('gone-relic'));
  assert.deepEqual(s.ids(), ['pickaxe']);
  s.add('runway');
  assert.deepEqual(JSON.parse(storage.m.get(KEY)).found, { 'gone-relic': 6, pickaxe: 5, runway: s.at('runway') }, 'a newer copy of the game keeps its find');
});

test('without storage, or with one that throws, the session still keeps its finds', () => {
  const a = createRelicStore(null, { now: () => 1 });
  assert.equal(a.add('runway'), true);
  assert.equal(a.count(), 1);
  assert.equal(a.info().stored, false);
  const angry = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('full'); } };
  const b = createRelicStore(angry, { now: () => 1 });
  assert.equal(b.add('runway'), true);
  assert.equal(b.payBonus('all'), true);
  assert.ok(b.has('runway') && b.bonusPaid('all'));
});
