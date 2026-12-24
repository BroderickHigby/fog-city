// The viewers' record: the serial never repeats, the quarter and the pay are owed until booked and paid once across
// a reload, the landmarks learned, the best scores, and a broken record made safe.
import assert from 'node:assert/strict';
import test from 'node:test';
import { STORAGE_KEY, KEEP_BOOKED, cleanRecord, createRecord } from './record.mjs';

function memory(text = null) {
  const store = new Map(text === null ? [] : [[STORAGE_KEY, text]]);
  return { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), text: () => store.get(STORAGE_KEY) };
}
const result = (over = {}) => ({ id: 'viewer:coit-1', viewer: 'coit', paid: true, cents: 840, score: 9, caught: 2, missed: 1, falseFlags: 0, learned: ['pyramid', 'goldenGate'], ...over });

test('a look: the serial, the quarter owed at once, the pay owed at the end, each booked once', () => {
  const storage = memory(), rec = createRecord(storage);
  const a = rec.begin('coit');
  assert.deepEqual(a, { serial: 1, first: true, firstEver: true });
  assert.deepEqual(rec.owed(), [{ id: 'viewer:coit-1-coin', cents: -25 }]);
  rec.flush();
  assert.equal(rec.judged(result()), true);
  assert.equal(rec.judged(result()), false, 'an end told twice');
  assert.deepEqual(rec.owed().map((o) => o.id), ['viewer:coit-1-coin', 'viewer:coit-1']);
  assert.equal(rec.booked('viewer:coit-1-coin'), true);
  assert.equal(rec.booked('viewer:coit-1-coin'), false);
  assert.equal(rec.booked('viewer:nowhere-9'), false);
  rec.flush();
  // a reload: the pay still owed, the quarter not again, the next look a new serial and no longer the first
  const again = createRecord(storage);
  assert.deepEqual(again.owed(), [{ id: 'viewer:coit-1', cents: 840 }]);
  assert.equal(again.isBooked('viewer:coit-1-coin'), true);
  assert.equal(again.judged(result()), false, 'owed is judged');
  again.booked('viewer:coit-1');
  assert.equal(again.judged(result()), false, 'booked is judged');
  assert.equal(again.hasOwed(), false);
  const b = again.begin('coit');
  assert.deepEqual(b, { serial: 2, first: false, firstEver: false });
  assert.equal(again.begin('nowhere'), null);
  const v = again.viewer('coit');
  assert.deepEqual(v, { looks: 2, paid: 1, best: 9, learned: ['pyramid', 'goldenGate'] });
  assert.equal(again.viewer('nowhere'), null);
  assert.deepEqual(again.totals(), { looks: 2, paid: 1, unpaid: 0, cents: 840, caught: 2, missed: 1, falseFlags: 0, learned: 2, places: 1 });
});

test('an unpaid look pays nothing but its landmarks are learned; the best score is the best paid one', () => {
  const rec = createRecord(null);
  rec.begin('twin');
  assert.equal(rec.judged(result({ id: 'viewer:twin-1', viewer: 'twin', paid: false, cents: 0, score: 4, learned: ['sutro', 'coit', 'nowhere'] })), true);
  assert.deepEqual(rec.owed().map((o) => o.id), ['viewer:twin-1-coin']);
  assert.deepEqual(rec.viewer('twin'), { looks: 1, paid: 0, best: 0, learned: ['sutro', 'coit'] });
  rec.begin('twin');
  rec.judged(result({ id: 'viewer:twin-2', viewer: 'twin', score: 3, learned: ['sutro', 'bayBridge'] }));
  rec.begin('twin');
  rec.judged(result({ id: 'viewer:twin-3', viewer: 'twin', score: 7, learned: [] }));
  assert.deepEqual(rec.viewer('twin'), { looks: 3, paid: 2, best: 7, learned: ['sutro', 'coit', 'bayBridge'] });
  assert.equal(rec.totals().unpaid, 1);
  assert.equal(rec.judged(result({ id: 'viewer:x-1', viewer: 'nowhere' })), false);
  // (a landmark the viewer does not see is never learned there: Coit Tower's telescope has no Alcatraz)
  rec.begin('coit');
  rec.judged(result({ id: 'viewer:coit-4', learned: ['alcatraz', 'lombard'] }));
  assert.deepEqual(rec.viewer('coit').learned, ['lombard']);
  assert.equal(rec.taught(), false);
  rec.teach();
  assert.equal(rec.taught(), true);
});

test('a broken record is made safe: bad lines dropped, numbers zero, the serial never goes back', () => {
  for (const text of ['{', '[]', 'null', '{"v":2,"serial":40}', '"text"']) {
    const rec = createRecord(memory(text));
    assert.deepEqual(rec.totals(), { looks: 0, paid: 0, unpaid: 0, cents: 0, caught: 0, missed: 0, falseFlags: 0, learned: 0, places: 0 }, text);
    assert.equal(rec.begin('coit').serial, 1, text);
  }
  const r = cleanRecord({
    v: 1, serial: -3, looks: 'many', paid: 2.5, cents: 1e300, caught: 4, taught: 'yes',
    viewers: { coit: { looks: 2, paid: 9, best: -1 }, nowhere: { looks: 5 } },
    learned: { coit: ['pyramid', 'pyramid', 'alcatraz', 7], twin: 'sutro' },
    booked: ['viewer:coit-7', 'request:9', 12],
    owed: [
      { id: 'viewer:coit-7', cents: 500 }, // (booked already)
      { id: 'viewer:coit-8', cents: 500 },
      { id: 'viewer:coit-8-coin', cents: -25 },
      { id: 'viewer:coit-9-coin', cents: 25 }, // (a quarter is never paid out)
      { id: 'viewer:coit-10', cents: 99999 }, // (more than a look pays)
      { id: 'happening:1', cents: 500 },
      { id: 'viewer:coit-11', cents: 1.5 },
      null,
    ],
  });
  assert.equal(r.looks, 0);
  assert.equal(r.paid, 0);
  assert.equal(r.cents, 0);
  assert.equal(r.caught, 4);
  assert.equal(r.taught, false);
  assert.deepEqual(r.viewers.coit, { looks: 2, paid: 2, best: 0 });
  assert.equal(r.viewers.nowhere, undefined);
  assert.deepEqual(r.learned.coit, ['pyramid']);
  assert.deepEqual(r.learned.twin, []);
  assert.deepEqual(r.booked, ['viewer:coit-7']);
  assert.deepEqual(r.owed, [{ id: 'viewer:coit-8', cents: 500 }, { id: 'viewer:coit-8-coin', cents: -25 }]);
  assert.equal(r.serial, 8, 'the serial goes on from the lines it has handed out');
  // a storage that throws: the record lives in memory
  const broken = { getItem() { throw new Error('closed'); }, setItem() { throw new Error('full'); } };
  const rec = createRecord(broken);
  assert.equal(rec.begin('alamo').serial, 1);
  rec.flush();
  assert.equal(rec.dirty(), false);
  // the booked list keeps its last KEEP_BOOKED
  const many = createRecord(null);
  for (let i = 0; i < KEEP_BOOKED + 30; i++) { const { serial } = many.begin('mason'); many.booked('viewer:mason-' + serial + '-coin'); }
  const store = memory();
  const kept = createRecord(store);
  kept.begin('mason');
  kept.flush();
  assert.equal(JSON.parse(store.text()).booked.length, 0);
  assert.ok(many.isBooked('viewer:mason-' + (KEEP_BOOKED + 30) + '-coin') && !many.isBooked('viewer:mason-1-coin'));
});

test('the record is written only when it changed', () => {
  const storage = memory(), rec = createRecord(storage);
  rec.flush();
  assert.equal(storage.text(), undefined);
  rec.begin('bernal');
  assert.equal(rec.dirty(), true);
  rec.flush();
  const text = storage.text();
  assert.equal(JSON.parse(text).serial, 1);
  rec.flush();
  assert.equal(storage.text(), text);
});
