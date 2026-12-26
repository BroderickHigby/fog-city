import test from 'node:test';
import assert from 'node:assert/strict';
import { ROBOT_CENTS, beat, beginPay, createPay, record, settled } from './pay.mjs';

test('twenty robots pay twenty times the same, each under a line of its own', () => {
  const s = createPay(() => .3); beginPay(s);
  for (let i = 0; i < 20; i++) assert.equal(beat(s, i, 1), ROBOT_CENTS);
  assert.equal(s.cents, 20 * ROBOT_CENTS); assert.equal(s.beaten, 20);
  assert.equal(new Set(s.owed.map((o) => o.id)).size, 20); assert.equal(s.owed.reduce((a, o) => a + o.cents, 0), 100_000);
});

test('one that comes back in the same wave pays once; in the next wave it pays again', () => {
  const s = createPay(() => .3); beginPay(s);
  assert.deepEqual([beat(s, 7, 1), beat(s, 7, 1), beat(s, 7, 2)], [ROBOT_CENTS, 0, ROBOT_CENTS]);
});

test('what was not booked is still owed on the next visit, and never under an id that was used', () => {
  const s = createPay(() => .3); beginPay(s); beat(s, 1, 1); beat(s, 2, 1); settled(s, s.owed[0].id);
  const again = createPay(() => .9, JSON.parse(JSON.stringify(record(s))));
  assert.equal(again.owed.length, 1); beginPay(again); beat(again, 1, 1);
  assert.deepEqual(again.owed.map((o) => o.id.split('-').at(-1)), ['2', '3']);
});

test('a long night with no wallet loses no money', () => {
  const s = createPay(() => .3); beginPay(s); for (let i = 0; i < 200; i++) beat(s, i, 1);
  assert.ok(s.owed.length <= 60); assert.equal(s.owed.reduce((a, o) => a + o.cents, 0), 200 * ROBOT_CENTS);
});

test('a broken record begins anew', () => {
  for (const bad of [null, 5, { owed: [{ id: 'shop:car', cents: 5 }, { id: 'happening:robots-a-1', cents: -5 }], key: '../', serial: -2 }]) {
    const s = createPay(() => .3, bad); assert.deepEqual(s.owed, []); assert.equal(s.serial, 0); assert.match(s.key, /^[0-9a-z]+$/);
  }
});
