// node --test waterfront/big-tipper/big-tipper.spec-node.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { BIG_TIP, bigTipCents, eligible, revealWords, rollBigTip } from './rules.mjs';
import { createBigTipRecord, KEY } from './record.mjs';
import { attachBigTipper } from './index.js';

const memory = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), m }; };

test('the big tip is twice the fare, at least $20 and at most $80, in steps of $5', () => {
  assert.equal(bigTipCents(1000), 2000);
  assert.equal(bigTipCents(500), 2000);
  assert.equal(bigTipCents(6000), 8000);
  assert.equal(bigTipCents(1730), 3500);
  assert.equal(bigTipCents(0), 2000);
});

test('one in twenty, and surely by the 30th paid fare since the last; a test switch forces the next one', () => {
  assert.equal(rollBigTip({ since: 29 }, 0.99), true);
  assert.equal(rollBigTip({ since: 3 }, 0.04), true);
  assert.equal(rollBigTip({ since: 3 }, 0.06), false);
  assert.equal(rollBigTip({ since: 0 }, 0.99, { force: true }), true);
});

test('Ride along and a fare that paid nothing are never big tippers', () => {
  assert.equal(eligible({ cents: 1500, mode: 'ride_along' }), false);
  assert.equal(eligible({ cents: 0, mode: 'drive' }), false);
  assert.equal(eligible({ cents: 1500, mode: 'drive' }), true);
  assert.equal(eligible(null), false);
});

test('the record counts fares since the last big tip, resets on one, survives a reload, and pays a trip once', () => {
  const s = memory(), r = createBigTipRecord(s);
  r.plain(); r.plain();
  assert.equal(r.data().since, 2);
  assert.equal(r.tipped('t1', 2000), true);
  assert.equal(r.tipped('t1', 2000), false);
  assert.equal(r.data().since, 0);
  r.plain();
  const again = createBigTipRecord(s);
  assert.deepEqual({ since: again.data().since, count: again.data().count, total: again.data().total }, { since: 1, count: 1, total: 2000 });
  assert.equal(again.has('t1'), true);
  assert.ok(s.m.has(KEY));
  // a broken record starts again
  s.setItem(KEY, '{nope');
  assert.equal(createBigTipRecord(s).data().since, 0);
});

test('over 10,000 seeded fares the share is about one in fifteen to twenty, and no wait is over 30 fares', () => {
  let seed = 12345;
  const rand = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  let since = 0, hits = 0, worst = 0;
  for (let i = 0; i < 10000; i++) {
    if (rollBigTip({ since }, rand())) { hits++; worst = Math.max(worst, since + 1); since = 0; } else since++;
  }
  const share = hits / 10000;
  assert.ok(share >= 0.05 && share <= 0.08, String(share));
  assert.ok(worst <= BIG_TIP.by, String(worst));
});

test('the module: a paid fare that rolls a big tip books one line under its own id and says it in two notes, once per trip', async () => {
  const listeners = [], notes = [], lines = [];
  const ctx = {
    storage: memory(), params: new URLSearchParams(''),
    on: (fn, types) => listeners.push({ fn, types }),
    notes: { note: (n) => notes.push(n) },
    meter: { adjust: (id, cents) => { lines.push([id, cents]); return Promise.resolve(); } },
  };
  const rolls = [0.5, 0.01, 0.01];
  const m = attachBigTipper(ctx, { random: () => rolls.shift() ?? 0.99 });
  const emit = (e) => { for (const l of listeners) if (!l.types || l.types.includes(e.type)) l.fn(e); };
  emit({ type: 'fare', cents: 1500, mode: 'drive', tripId: 'a' }); // 0.5: no
  emit({ type: 'fare', cents: 1500, mode: 'ride_along', tripId: 'b' }); // never
  emit({ type: 'fare', cents: 1500, mode: 'drive', tripId: 'c' }); // 0.01: yes
  emit({ type: 'fare', cents: 1500, mode: 'drive', tripId: 'c' }); // the same trip again: nothing
  assert.deepEqual(lines, [['bigtip:c', 3000]]);
  assert.equal(notes.length, 1);
  assert.equal(notes[0].title, 'Big tipper!');
  await new Promise((r) => setTimeout(r, 1700));
  assert.equal(notes.length, 2);
  assert.equal(notes[1].title, '+$30 tip');
  assert.notEqual(notes[0].key, notes[1].key, 'the reveal and the amount never merge into one note');
  assert.equal(m.info().since, 0);
  assert.equal(m.info().count, 1);
  assert.deepEqual(revealWords(3000).then.title, '+$30 tip');
});

test('?bigtip=1 makes the next paid fare a big tipper, then the dice decide again', () => {
  const listeners = [], lines = [];
  const ctx = { storage: memory(), params: new URLSearchParams('bigtip=1'), on: (fn) => listeners.push(fn), notes: { note() {} },
    meter: { adjust: (id, c) => { lines.push(id); } } };
  attachBigTipper(ctx, { random: () => 0.99 });
  for (const id of ['x', 'y']) for (const fn of listeners) fn({ type: 'fare', cents: 2000, mode: 'drive', tripId: id });
  assert.deepEqual(lines, ['bigtip:x']);
});
