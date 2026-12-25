// The game money of a race: node --test waterfront/phone-race/purse.spec-node.mjs
// The owner's wish of December 25: $1,000 on every race, won or lost. These tests came before the code.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createPurse, dollars, PURSE } from './purse.mjs';

const memory = (start = {}) => { const kept = new Map(Object.entries(start)); return { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, String(v)), kept }; };
const with$ = (money) => { const storage = memory({ 'fogcity.phone.purse': JSON.stringify({ money }) }); return { storage, purse: createPurse(storage) }; };

test('first place pays $1,000, every other place costs $1,000', () => {
  assert.equal(createPurse(memory()).money, PURSE.start); assert.equal(PURSE.entry, 1000);
  for (const [place, by] of [[1, 1000], [2, -1000], [3, -1000], [6, -1000]]) { const it = createPurse(memory()); it.enter(); assert.equal(it.settle(place), by, `place ${place}`); assert.equal(it.money, PURSE.start + by); }
});

test('a race counts exactly once', () => {
  const it = createPurse(memory()); it.enter();
  assert.equal(it.settle(1), 1000); assert.equal(it.settle(1), 0); assert.equal(it.leave(), 0, 'the race is over, nothing is lost by going to the menu'); assert.equal(it.money, PURSE.start + 1000);
  it.enter(); it.settle(4); assert.equal(it.money, PURSE.start);
});

test('who leaves after Go loses the entry, before Go nothing', () => {
  const it = createPurse(memory()); assert.equal(it.leave(), 0); it.enter(); assert.equal(it.atStake, 1000); assert.equal(it.leave(), -1000); assert.equal(it.money, PURSE.start - 1000); assert.equal(it.leave(), 0); assert.equal(it.atStake, 0);
});

test('a race that the game itself broke off costs nothing', () => {
  const storage = memory(), it = createPurse(storage); it.enter(); it.settle(1); it.enter();
  assert.equal(createPurse(storage).money, PURSE.start + 1000, 'after the next start of the app');
  it.void(); assert.equal(it.settle(6), 0); assert.equal(it.money, PURSE.start + 1000);
});

test('with less than $1,000 the entry is free: a win pays all the same, and nobody goes below $0', () => {
  const { purse, storage } = with$(400); assert.equal(purse.entry, 0); purse.enter(); assert.equal(purse.settle(5), 0); assert.equal(purse.money, 400);
  purse.enter(); assert.equal(purse.leave(), 0); purse.enter(); assert.equal(purse.settle(1), 1000); assert.equal(purse.money, 1400); assert.equal(purse.entry, 1000);
  purse.enter(); purse.settle(2); assert.equal(purse.money, 400);
  const last = with$(1000).purse; last.enter(); last.settle(6); assert.equal(last.money, 0); last.enter(); last.settle(6); assert.equal(last.money, 0);
  assert.equal(createPurse(storage).money, 400);
});

test('it stays on the device; broken or missing storage never stops the game', () => {
  const storage = memory(), it = createPurse(storage); for (let i = 0; i < 3; i++) { it.enter(); it.settle(1); }
  assert.equal(createPurse(storage).money, PURSE.start + 3000);
  for (const bad of ['{oops', 'null', '{"money":-4}', '{"money":"1e9"}', '{"money":12.5}']) assert.equal(createPurse(memory({ 'fogcity.phone.purse': bad })).money, PURSE.start, bad);
  const none = createPurse({ getItem() { throw Error('no'); }, setItem() { throw Error('no'); } }); none.enter(); assert.equal(none.settle(1), 1000);
  const drive = createPurse(null); drive.enter(); assert.equal(drive.settle(4), -1000);
});

test('money is written the American way, and with its sign where it moves', () => {
  assert.deepEqual([0, 400, 5000, 12000, 1250000].map((n) => dollars(n)), ['$0', '$400', '$5,000', '$12,000', '$1,250,000']);
  assert.deepEqual([1000, -1000, 0].map((n) => dollars(n, true)), ['+$1,000', '−$1,000', '$0']);
});
