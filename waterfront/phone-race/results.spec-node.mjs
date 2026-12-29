// What the small race remembers: node --test waterfront/phone-race/results.spec-node.mjs
import assert from 'node:assert/strict';
import test from 'node:test';
import { RULES } from './race.mjs';
import { answerAt, createResults, edgeAt, hardAt, LEVELS, paceAt, pushAt } from './results.mjs';

const memory = (start = {}) => { const kept = new Map(Object.entries(start)); return { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v), kept }; };

test('the best time stays, and only a faster race is a record', () => {
  const storage = memory(), it = createResults(storage);
  assert.deepEqual(it.finish(3, 140), { best: null, record: false }, 'the first race has nothing to beat');
  assert.deepEqual(it.finish(3, 150), { best: 140, record: false });
  assert.deepEqual(it.finish(3, 130), { best: 140, record: true });
  assert.equal(createResults(storage).best, 130, 'after the next start of the app');
});

test('the way back has a best time of its own', () => {
  const storage = memory({ 'fogcity.phone.results': JSON.stringify({ best: 125, level: 4 }) }), it = createResults(storage); // (what an earlier version kept)
  assert.deepEqual(it.finish(2, 119, 6, true), { best: null, record: false }, 'the first race back has nothing to beat');
  assert.deepEqual(it.finish(2, 118, 6, true), { best: 119, record: true });
  assert.deepEqual(it.finish(2, 126, 6), { best: 125, record: false });
  assert.deepEqual(createResults(storage).finish(2, 130, 6, true), { best: 118, record: false }, 'after the next start of the app');
  assert.equal(createResults(storage).level, 3, 'one level for both ways: this was the third race without a win');
});

test('each piece of the street has best times of its own, and all have one level', () => {
  const storage = memory(), first = createResults(storage), second = createResults(storage, 'gate');
  first.finish(2, 125); first.finish(2, 119, 6, true);
  assert.deepEqual(second.finish(2, 96), { best: null, record: false }, 'the first race on the second piece has nothing to beat');
  const again = createResults(storage, 'gate');
  assert.deepEqual(again.finish(1, 95), { best: 96, record: true });
  assert.deepEqual(again.finish(2, 92, 6, true), { best: null, record: false });
  const home = createResults(storage);
  assert.equal(home.level, LEVELS.first + 1, 'the win on the second piece counts here too');
  assert.deepEqual(home.finish(2, 126), { best: 125, record: false });
  assert.deepEqual(home.finish(2, 118, 6, true), { best: 119, record: true });
  assert.deepEqual(createResults(storage, 'gate').finish(2, 91, 6, true), { best: 92, record: true });
});

test('a win makes the rivals faster, a last place slower, within limits', () => {
  const it = createResults(memory());
  assert.deepEqual([it.pace, it.push, it.edge, it.hard], [paceAt, pushAt, edgeAt, hardAt].map((of) => of(LEVELS.first)));
  it.finish(1, 130); assert.equal(it.level, LEVELS.first + 1);
  it.finish(3, 130); assert.equal(it.level, LEVELS.first + 1);
  for (let i = 0; i < 12; i++) it.finish(6, 170);
  assert.equal(it.pace, paceAt(0)); assert.equal(it.push, pushAt(0)); assert.ok(it.push >= LEVELS.calm);
  for (let i = 0; i < 12; i++) it.finish(1, 120);
  assert.equal(it.pace, paceAt(LEVELS.most));
  assert.ok(it.pace > 1.04 && it.pace < 1.1, 'at the top they are a little quicker than the player\'s own car'); assert.ok(it.push > 1 && it.push === pushAt(LEVELS.most));
  // (each win makes the next race harder in all four things)
  for (let level = 0; level < LEVELS.most; level++) for (const of of [paceAt, edgeAt]) assert.ok(of(level + 1) > of(level), `${of.name} ${level}`);
  for (let level = 0; level < LEVELS.most; level++) for (const of of [pushAt, hardAt]) assert.ok(of(level + 1) >= of(level), `${of.name} ${level}`);
  assert.ok(hardAt(LEVELS.most) > hardAt(0) + .5 && pushAt(LEVELS.most) > pushAt(0) + .5);
  assert.deepEqual([createResults().pace, createResults().push, createResults().hard, createResults().edge], [RULES.pace, RULES.push, RULES.hard, 0], 'a race that is not remembered');
});

test('a rocket hit wakes the others up more at every level, and not at all for a new player', () => {
  const storage = memory(), it = createResults(storage); assert.equal(it.answer, 0, 'the first race: a hit is only good');
  it.finish(6, 150); assert.equal(it.answer, 0, 'after a last place too');
  for (let i = 0; i < 20; i++) { const was = [it.level, it.answer]; it.finish(1, 140); if (it.level > Math.max(was[0], LEVELS.first)) assert.ok(it.answer > was[1], `level ${it.level}`); }
  assert.equal(it.level, LEVELS.most); assert.ok(it.answer > .1 && it.answer < .3, `at the top ${it.answer}: never more than stronger() gives`);
  assert.equal(it.answer, answerAt(LEVELS.most)); assert.equal(createResults().answer, RULES.answer, 'a race that is not remembered');
});

test('the last half of the field makes the next race easier', () => {
  const level = (place, cars) => { const it = createResults(memory()); it.finish(place, 140, cars); return it.level - LEVELS.first; };
  assert.deepEqual([1, 2, 3, 4, 6].map((p) => level(p, 6)), [1, 0, 0, -1, -1]);
  assert.deepEqual([1, 2, 6, 7, 12].map((p) => level(p, 12)), [1, 0, 0, -1, -1]);
});

test('three races without a win make the next one easier, over a restart of the app too', () => {
  const storage = memory(), levels = (places) => places.map((p) => { const it = createResults(storage); it.finish(p, 140); return it.level - LEVELS.first; });
  assert.deepEqual(levels([1, 2, 3]), [1, 1, 1]);
  assert.deepEqual(levels([2, 2, 2, 2]), [0, 0, 0, -1], 'the third one, and three more');
  assert.deepEqual(levels([2, 2, 1, 2, 2, 3]), [-1, -1, 0, 0, 0, -1], 'a win begins the count again');
  // (and in the race after them the rivals have a bad day; it is over with the next win)
  const it = createResults(memory()), edges = [2, 2, 2, 1, 2].map((p) => { it.finish(p, 140); return it.edge; }), usual = edgeAt(LEVELS.first);
  assert.ok(edges[0] === usual && edges[1] === usual && edges[2] < usual - 1 && edges[3] >= usual && edges[4] >= usual, edges.join(' '));
});

test('broken or missing storage never stops the game; a test race is not remembered', () => {
  assert.equal(createResults(memory({ 'fogcity.phone.results': '{oops' })).best, null);
  assert.equal(createResults({ getItem() { throw Error('no'); }, setItem() { throw Error('no'); } }).finish(1, 100).record, false);
  const it = createResults(null);
  assert.equal(it.pace, RULES.pace); assert.equal(it.push, RULES.push);
  assert.deepEqual(it.finish(1, 100), {});
});
