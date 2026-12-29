// The mixer's record: serials, results, best times, owed and booked lines, tips, and a bad save made safe.
import assert from 'node:assert/strict';
import test from 'node:test';
import { KEEP_BOOKED, STORAGE_KEY, cleanRecord, createRecord } from './record.mjs';
import { resultOf } from './rules.mjs';

function memory(text = null) {
  const m = new Map(text === null ? [] : [[STORAGE_KEY, text]]);
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), map: m };
}

test('a run: its serial is written at once; its pay is owed until booked, and booked once', () => {
  const store = memory();
  const rec = createRecord(store);
  const { serial, first } = rec.begin();
  assert.equal(serial, 1);
  assert.equal(first, true);
  rec.flush();
  assert.equal(JSON.parse(store.map.get(STORAGE_KEY)).serial, 1);
  const res = resultOf({ serial, how: 'escaped', cornered: 0, spotted: 0, seconds: 40, clock: 90 });
  assert.ok(rec.judged(res));
  assert.equal(rec.judged(res), false); // (a repeated end changes nothing)
  assert.deepEqual(rec.owed(), [{ id: 'mixer:1', cents: res.cents }]);
  rec.flush();
  // a reload before the line is booked still owes it
  const again = createRecord(store);
  assert.deepEqual(again.owed(), [{ id: 'mixer:1', cents: res.cents }]);
  assert.ok(again.booked('mixer:1'));
  assert.equal(again.booked('mixer:1'), false);
  assert.equal(again.hasOwed(), false);
  assert.ok(again.isBooked('mixer:1'));
  assert.equal(again.judged(res), false); // (already in the wallet)
  assert.equal(again.begin().serial, 2);
  assert.equal(again.begin().first, false);
});

test('the totals: escapes, clean, unseen, caught, late, left, corners, pay and the best times', () => {
  const rec = createRecord(null);
  const run = (how, cornered, spotted, seconds) => { const { serial } = rec.begin(); rec.judged(resultOf({ serial, how, cornered, spotted, seconds, clock: 90 })); };
  run('escaped', 0, 0, 50);
  run('escaped', 0, 2, 30);
  run('escaped', 1, 1, 25);
  run('caught', 3, 3, 40);
  run('late', 1, 1, 90);
  run('left', 0, 0, 12);
  const t = rec.totals();
  assert.deepEqual([t.runs, t.escapes, t.clean, t.unseen, t.caught, t.late, t.left, t.corners], [6, 3, 2, 1, 1, 1, 1, 5]);
  assert.equal(t.best, 25);
  assert.equal(t.bestClean, 30);
  assert.equal(t.bestUnseen, 50);
  assert.equal(t.cents, rec.owed().reduce((n, o) => n + o.cents, 0));
  assert.equal(rec.owed().length, 3);
});

test('tips are told once', () => {
  const store = memory();
  const rec = createRecord(store);
  assert.equal(rec.told('near'), false);
  rec.tell('near');
  rec.tell('near');
  rec.tell('nonsense');
  rec.flush();
  const again = createRecord(store);
  assert.ok(again.told('near'));
  assert.equal(again.told('corner'), false);
  assert.deepEqual(JSON.parse(store.map.get(STORAGE_KEY)).tips, ['near']);
});

test('a bad save is made safe; serials never go back', () => {
  assert.deepEqual(createRecord(memory('{nope')).totals().runs, 0);
  const r = cleanRecord({
    v: 1, serial: 2, runs: -4, escapes: 9, clean: 'x', cents: 1.5, best: -3, bestClean: 41.26, tips: ['near', 'near', 'bogus', 7],
    owed: [{ id: 'mixer:7', cents: 5000 }, { id: 'mixer:8', cents: 999999 }, { id: 'viewer:x-1', cents: 10 }, { id: 'mixer:9', cents: 4000 }],
    booked: ['mixer:9', 'mixer:12', 5, 'other:1'],
  });
  assert.equal(r.runs, 0);
  assert.equal(r.escapes, 0);
  assert.equal(r.clean, 0);
  assert.equal(r.cents, 0);
  assert.equal(r.best, null);
  assert.equal(r.bestClean, 41.3);
  assert.deepEqual(r.tips, ['near']);
  assert.deepEqual(r.owed, [{ id: 'mixer:7', cents: 5000 }]);
  assert.deepEqual(r.booked, ['mixer:9', 'mixer:12']);
  assert.equal(r.serial, 12);
  assert.equal(cleanRecord({ v: 2, runs: 5 }).runs, 0);
  const many = cleanRecord({ v: 1, booked: Array.from({ length: 300 }, (_, i) => 'mixer:' + i) });
  assert.equal(many.booked.length, KEEP_BOOKED);
  assert.equal(many.booked[0], 'mixer:100');
  // (a storage that throws: the record lives on in memory)
  const broken = { getItem() { throw new Error('closed'); }, setItem() { throw new Error('full'); } };
  const rec = createRecord(broken);
  rec.begin();
  rec.flush();
  assert.equal(rec.totals().runs, 1);
});
