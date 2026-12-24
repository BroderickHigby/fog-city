import test from 'node:test';
import assert from 'node:assert/strict';
import { KEEP_BOOKED, STORAGE_KEY, cleanRecord, createRecord } from './record.mjs';

function fakeStorage(seed = {}) {
  const m = new Map(Object.entries(seed));
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), map: m };
}

test('a met request owes its tip until it is booked, and a reload pays nothing twice', () => {
  const storage = fakeStorage();
  const r = createRecord(storage);
  r.boarded('spill');
  assert.equal(r.judged({ id: 'request:t1', kind: 'spill', met: true, cents: 500, title: 'Don\'t spill' }), true);
  assert.equal(r.judged({ id: 'request:t1', kind: 'spill', met: true, cents: 500 }), false, 'the same drop-off twice');
  assert.deepEqual(r.owed().map((o) => o.id), ['request:t1']);
  r.flush();
  // a reload before the wallet took it: still owed, once
  const again = createRecord(storage);
  assert.deepEqual(again.owed().map((o) => [o.id, o.cents]), [['request:t1', 500]]);
  assert.equal(again.booked('request:t1'), true);
  assert.equal(again.booked('request:t1'), false);
  again.flush();
  // a reload after: nothing owed, the line known as booked, the same id judged again changes nothing
  const third = createRecord(storage);
  assert.deepEqual(third.owed(), []);
  assert.equal(third.isBooked('request:t1'), true);
  assert.equal(third.judged({ id: 'request:t1', kind: 'spill', met: true, cents: 500 }), false);
  assert.deepEqual(third.totals(), { asked: 1, met: 1, tips: 500, fares: 1, kinds: { scenic: { asked: 0, met: 0 }, late: { asked: 0, met: 0 }, spill: { asked: 1, met: 1 }, quiet: { asked: 0, met: 0 }, air: { asked: 0, met: 0 }, drift: { asked: 0, met: 0 } } });
});

test('a request not met owes nothing; the kinds asked last and the dry run are kept', () => {
  const r = createRecord(fakeStorage());
  r.boarded(null); r.boarded(null);
  assert.equal(r.dry(), 2);
  r.boarded('air');
  assert.equal(r.last(), 'air');
  assert.equal(r.dry(), 0);
  r.judged({ id: 'request:t2', kind: 'air', met: false });
  assert.deepEqual(r.owed(), []);
  assert.equal(r.totals().asked, 1);
  assert.equal(r.totals().met, 0);
});

test('a broken or strange record starts fresh and never throws', () => {
  for (const text of ['{', 'null', '[]', '{"v":2}', JSON.stringify({ v: 1, kinds: { scenic: { asked: -3, met: 'x' } }, last: 'teleport', owed: [{ id: 'gig:1', cents: 500, kind: 'air' }, { id: 'request:x', cents: 1.5, kind: 'air' }], booked: [5, 'request:y'] })]) {
    const r = createRecord(fakeStorage({ [STORAGE_KEY]: text }));
    assert.equal(r.totals().asked, 0);
    assert.equal(r.last(), null);
    assert.deepEqual(r.owed(), []);
  }
  const clean = cleanRecord({ v: 1, kinds: { late: { asked: 2, met: 5 } }, booked: ['request:y'], owed: [{ id: 'request:y', cents: 500, kind: 'late' }] });
  assert.equal(clean.kinds.late.met, 2, 'never more met than asked');
  assert.deepEqual(clean.owed, [], 'an owed line already booked is dropped');
  // no storage at all, or a storage that throws: the record lives in memory
  const memory = createRecord(null);
  memory.boarded('late'); memory.flush();
  assert.equal(memory.last(), 'late');
  const throwing = createRecord({ getItem() { throw new Error('denied'); }, setItem() { throw new Error('full'); } });
  throwing.judged({ id: 'request:z', kind: 'late', met: true, cents: 800 });
  throwing.flush();
  assert.equal(throwing.owed().length, 1);
});

test('the booked list keeps its last lines and the record is written only on a change', () => {
  const storage = fakeStorage();
  const r = createRecord(storage);
  for (let i = 0; i < KEEP_BOOKED + 30; i++) { r.judged({ id: 'request:' + i, kind: 'quiet', met: true, cents: 400 }); r.booked('request:' + i); }
  r.flush();
  const saved = JSON.parse(storage.map.get(STORAGE_KEY));
  assert.equal(saved.booked.length, KEEP_BOOKED);
  assert.equal(saved.booked.at(-1), 'request:' + (KEEP_BOOKED + 29));
  assert.equal(r.dirty(), false);
  storage.map.delete(STORAGE_KEY);
  r.flush();
  assert.equal(storage.map.has(STORAGE_KEY), false, 'nothing changed: nothing written');
});
