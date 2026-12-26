// node --test waterfront/flow/record.spec-node.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { RECORD, STORE_KEY, createRecord } from './record.mjs';

/** A localStorage stand-in that counts its writes (and can refuse them). */
function fakeStorage(seed = {}) {
  const map = new Map(Object.entries(seed));
  return {
    writes: 0, full: false,
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem(k, v) { if (this.full) throw new Error('QuotaExceededError'); this.writes++; map.set(k, String(v)); },
    raw: (k) => map.get(k),
  };
}
const chain = (points, o = {}) => ({ points, cents: Math.min(9900, points), moves: 3, chain: 2, top: 'Drift', counts: { drift: 2, near: 1 }, ...o });

test('a fresh record: nothing banked, nothing owed; a bank keeps the bests, the tips and the moves', () => {
  const s = fakeStorage(), r = createRecord(s, () => 1_700_000_000_000);
  assert.deepEqual([r.data().best, r.data().tips, r.data().chains, r.pending()], [0, 0, 0, null]);
  assert.deepEqual(r.bank(chain(640)), { best: true, previous: 0 });
  assert.deepEqual(r.bank(chain(300, { moves: 9, chain: 4 })), { best: false, previous: 640 });
  const d = r.data();
  assert.deepEqual([d.best, d.bestMoves, d.bestMultiplier, d.tips, d.chains, d.counts.drift, d.counts.near, d.owed], [640, 9, 4, 940, 2, 4, 2, 940]);
  // written at once, and read back by the next session
  const again = createRecord(s).data();
  assert.deepEqual([again.best, again.tips, again.chains, again.counts.drift], [640, 940, 2, 4]);
  assert.ok(s.raw(STORE_KEY).length < 600);
});

test('a broken or hostile record starts fresh and never throws', () => {
  for (const raw of ['{', 'null', '42', '[]', JSON.stringify({ best: -5, tips: 'lots', counts: { drift: 1e999, near: 3.7 }, hints: { a: true, b: 'yes' }, pending: { id: 'x', cents: 5 } })]) {
    const d = createRecord(fakeStorage({ [STORE_KEY]: raw })).data();
    assert.equal(d.best, 0, raw);
    assert.equal(d.tips, 0, raw);
    assert.ok(Number.isInteger(d.counts.drift) && d.counts.near <= 3, raw);
    assert.equal(d.pending, null, raw);
  }
  const d = createRecord(fakeStorage({ [STORE_KEY]: JSON.stringify({ hints: { chain: true, near: 'yes' } }) })).data();
  assert.deepEqual(d.hints, { chain: true });
});

test('with no storage (a private window) it works for the session; a full storage keeps it in memory', () => {
  const r = createRecord(null);
  r.bank(chain(500));
  assert.equal(r.data().tips, 500);
  const s = fakeStorage();
  s.full = true;
  const f = createRecord(s);
  assert.doesNotThrow(() => f.bank(chain(500)));
  assert.equal(f.data().best, 500);
});

test('hints: each is shown once, for ever', () => {
  const s = fakeStorage(), r = createRecord(s);
  assert.equal(r.seen('chain'), false);
  assert.equal(r.show('chain'), true);
  assert.equal(r.show('chain'), false);
  assert.equal(createRecord(s).seen('chain'), true);
});

test('the wallet: under a dollar is carried; a line waits for its book-keeping and has an id never used twice', () => {
  let now = 1_700_000_000_000;
  const s = fakeStorage(), r = createRecord(s, () => now);
  r.bank(chain(60));
  assert.equal(r.line(100), null);                  // 60 cents: carried
  r.bank(chain(70));
  const first = r.line(200);
  assert.deepEqual(first, { id: 'flow:' + Math.floor(now / 1000), cents: 130 });
  assert.equal(r.data().owed, 0);
  // no second line while the first one is on its way
  r.bank(chain(500));
  assert.equal(r.line(2000), null);
  r.booked(first.id);
  assert.equal(r.pending(), null);
  // at most one line in RECORD.every ticks
  assert.equal(r.line(200 + RECORD.every - 1), null);
  const second = r.line(200 + RECORD.every);
  assert.equal(second.cents, 500);
  assert.notEqual(second.id, first.id);
  r.booked('flow:other');                          // (a wrong id changes nothing)
  assert.deepEqual(r.pending(), second);
  r.booked(second.id);
  // a cleared record (a new browser profile) at the same second: still a new id
  const fresh = createRecord(fakeStorage(), () => now);
  fresh.bank(chain(200));
  const third = fresh.line(0);
  now += 1000;
  assert.ok(third.id.startsWith('flow:'));
});

test('a line the page closed on is still pending at the next start, under the same id', () => {
  const s = fakeStorage(), r = createRecord(s, () => 1_700_000_000_000);
  r.bank(chain(450));
  const line = r.line(10);
  const next = createRecord(s, () => 1_700_000_100_000);
  assert.deepEqual(next.pending(), line);
  next.booked(line.id);
  assert.equal(createRecord(s).pending(), null);
});

test('a lost chain is only a count, written with the next save', () => {
  const s = fakeStorage(), r = createRecord(s);
  const writes = s.writes;
  r.bust();
  assert.equal(s.writes, writes);
  assert.equal(r.data().lost, 1);
  r.flush();
  assert.equal(createRecord(s).data().lost, 1);
});
