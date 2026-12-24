// What the small race remembers: node --test waterfront/phone-race/results.spec-node.mjs
import assert from 'node:assert/strict';
import test from 'node:test';
import { RULES } from './race.mjs';
import { createResults, LEVELS, paceAt, pushAt } from './results.mjs';

const memory = (start = {}) => { const kept = new Map(Object.entries(start)); return { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v), kept }; };

test('the best time stays, and only a faster race is a record', () => {
  const storage = memory(), it = createResults(storage);
  assert.deepEqual(it.finish(3, 140), { best: null, record: false }, 'the first race has nothing to beat');
  assert.deepEqual(it.finish(3, 150), { best: 140, record: false });
  assert.deepEqual(it.finish(3, 130), { best: 140, record: true });
  assert.equal(createResults(storage).best, 130, 'after the next start of the app');
});

test('a win makes the rivals faster, a last place slower, within limits', () => {
  const it = createResults(memory());
  assert.equal(it.pace, paceAt(LEVELS.first)); assert.equal(it.push, RULES.push, 'the first race has the usual share');
  it.finish(1, 130); assert.equal(it.level, LEVELS.first + 1);
  it.finish(3, 130); assert.equal(it.level, LEVELS.first + 1);
  for (let i = 0; i < 12; i++) it.finish(6, 170);
  assert.equal(it.pace, paceAt(0)); assert.equal(it.push, LEVELS.calm);
  for (let i = 0; i < 12; i++) it.finish(1, 120);
  assert.equal(it.pace, paceAt(LEVELS.most));
  assert.ok(it.pace > 1.04 && it.pace < 1.1, 'at the top they are a little quicker than the player\'s own car'); assert.ok(it.push > 1 && it.push === pushAt(LEVELS.most));
});

test('the last quarter of a bigger field makes the next race easier too', () => {
  const level = (place, cars) => { const it = createResults(memory()); it.finish(place, 140, cars); return it.level - LEVELS.first; };
  assert.deepEqual([1, 4, 5, 6].map((p) => level(p, 6)), [1, 0, -1, -1]);
  assert.deepEqual([1, 9, 10, 12].map((p) => level(p, 12)), [1, 0, -1, -1]);
});

test('broken or missing storage never stops the game; a test race is not remembered', () => {
  assert.equal(createResults(memory({ 'fogcity.phone.results': '{oops' })).best, null);
  assert.equal(createResults({ getItem() { throw Error('no'); }, setItem() { throw Error('no'); } }).finish(1, 100).record, false);
  const it = createResults(null);
  assert.equal(it.pace, RULES.pace); assert.equal(it.push, RULES.push);
  assert.deepEqual(it.finish(1, 100), {});
});
