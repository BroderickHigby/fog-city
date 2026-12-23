// The gripman's record (record.mjs): serials, pay once across a reload, best by leg, runs let go early.
import test from 'node:test';
import assert from 'node:assert/strict';
import { KEEP_RECENT, STORAGE_KEY, cleanRecord, createRecord } from './record.mjs';

const memory = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), map: m }; };
const res = (serial, over = {}) => ({ serial, leg: 'outbound', full: true, scored: true, score: 92, medal: 'gold', cents: 5700, xp: 280, served: 6, called: 6, letgos: 2, bells: 30, moved: 24, seconds: 900, ...over });

test('a serial a run, never used twice, not even after a reload', () => {
  const store = memory();
  let rec = createRecord(store);
  assert.equal(rec.start(), 1);
  assert.equal(rec.start(), 2);
  rec.flush();
  rec = createRecord(store);
  assert.equal(rec.start(), 3);
  // (a record that lost its count still steps past every pay line and run it remembers)
  const raw = JSON.parse(store.map.get(STORAGE_KEY));
  raw.serial = 0;
  raw.owed = [{ id: 'grip:41', cents: 2000 }];
  assert.equal(cleanRecord(raw).serial, 41);
});

test('a finished run owes its pay line once; once booked it is never owed again, across a reload', () => {
  const store = memory();
  let rec = createRecord(store);
  const serial = rec.start();
  assert.equal(rec.finish(res(serial), { title: 'Gold · 92', line: '6 of 6 stops' }), true);
  assert.equal(rec.finish(res(serial)), false, 'a repeated finish changes nothing');
  assert.deepEqual(rec.owed(), [{ id: 'grip:1', cents: 5700, title: 'Gold · 92', line: '6 of 6 stops' }]);
  rec.flush();
  // A reload before the wallet booked it: still owed, once.
  rec = createRecord(store);
  assert.deepEqual(rec.owed().map((o) => o.id), ['grip:1']);
  assert.equal(rec.booked('grip:1'), true);
  assert.equal(rec.booked('grip:1'), false);
  assert.equal(rec.hasOwed(), false);
  assert.equal(rec.isBooked('grip:1'), true);
  assert.equal(rec.totals().earned, 5700);
  rec.flush();
  rec = createRecord(store);
  assert.equal(rec.hasOwed(), false, 'booked, then reloaded: nothing owed');
  assert.equal(rec.finish(res(1)), false, 'and the same run cannot be paid again');
  const t = rec.totals();
  assert.deepEqual([t.runs, t.full, t.served, t.letgos, t.bells, t.moved, t.medals.gold], [1, 1, 6, 2, 30, 24, 1]);
});

test('the best score and medal by leg; runs picked up mid-line and unscored runs set no best', () => {
  const rec = createRecord(null);
  rec.finish(res(rec.start(), { score: 80, medal: 'silver' }));
  assert.deepEqual(rec.best('outbound'), { score: 80, medal: 'silver', seconds: 900, serial: 1 });
  rec.finish(res(rec.start(), { score: 70, medal: 'bronze' }));
  assert.equal(rec.best('outbound').score, 80, 'a lower score keeps the best');
  rec.finish(res(rec.start(), { full: false, score: 100, medal: null, cents: 3000 }));
  assert.equal(rec.best('outbound').score, 80, 'a part of a leg is no best');
  rec.finish(res(rec.start(), { scored: false, score: 100, cents: 0 }));
  assert.equal(rec.best('outbound').score, 80);
  rec.finish(res(rec.start(), { leg: 'inbound', score: 95 }));
  assert.equal(rec.best('inbound').medal, 'gold');
  assert.deepEqual(rec.totals().medals, { gold: 1, silver: 1, bronze: 1 });
  assert.equal(rec.owed().length, 4, 'the unscored run owes nothing');
  assert.equal(rec.recent().length, KEEP_RECENT);
  assert.equal(rec.recent().at(-1).leg, 'inbound');
});

test('a run let go early: counted, its stops served kept, no pay', () => {
  const rec = createRecord(null);
  const serial = rec.start();
  assert.equal(rec.early({ serial, leg: 'inbound', served: 2, called: 5, moved: 7 }), true);
  assert.equal(rec.early({ serial, leg: 'inbound', served: 2 }), false);
  assert.equal(rec.finish(res(serial)), false, 'a run let go early cannot be finished after');
  assert.equal(rec.hasOwed(), false);
  const t = rec.totals();
  assert.deepEqual([t.early, t.runs, t.served, t.moved], [1, 0, 2, 7]);
  assert.equal(rec.recent()[0].early, true);
});

test('a saved record made safe; a broken store does no harm', () => {
  assert.deepEqual(cleanRecord(null).owed, []);
  assert.equal(cleanRecord({ v: 2, runs: 5 }).runs, 0, 'another version starts over');
  const r = cleanRecord({
    v: 1, runs: -3, served: 2.5, best: { outbound: { score: 140, medal: 'platinum' }, sideways: { score: 1 } },
    owed: [{ id: 'grip:3', cents: 2500 }, { id: 'fare:3', cents: 9900 }, { id: 'grip:4', cents: -1 }, { id: 'grip:5', cents: 2000 }],
    booked: ['grip:5', 7, 'request:9'], recent: [{ leg: 'outbound', serial: 9, score: 'x' }, { leg: 'up' }],
  });
  assert.equal(r.runs, 0);
  assert.equal(r.served, 0);
  assert.deepEqual(r.best.outbound, { score: 100, medal: null, seconds: 0, serial: 0 });
  assert.equal(r.best.sideways, undefined);
  assert.deepEqual(r.owed.map((o) => o.id), ['grip:3'], 'only grip lines, paid, not yet booked');
  assert.deepEqual(r.booked, ['grip:5']);
  assert.equal(r.recent.length, 1);
  assert.equal(r.serial, 9);
  const broken = { getItem: () => '{not json', setItem: () => { throw new Error('full'); } };
  const rec = createRecord(broken);
  assert.equal(rec.start(), 1);
  assert.doesNotThrow(() => rec.flush());
  assert.equal(rec.dirty(), false);
});
