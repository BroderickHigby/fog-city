// The regulars' record: the stories kept, the tips owed and paid once (across a reload and two tabs), a broken or
// old record that never breaks the game.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CAST, IDS, RIDES, regularOf } from './cast.mjs';
import { createRide, boardRide, stepRide, answerRide, finishRide, openCast } from './rules.mjs';
import { STORAGE_KEY, KEEP_OWED, MAX_ROUND, createRecord, cleanRecord, mergeRecords, lineId, parseLine } from './record.mjs';
import { createTaximeter } from '../taximeter.mjs';

function memory(seed = {}) {
  const m = new Map(Object.entries(seed));
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)); }, removeItem: (k) => { m.delete(k); }, map: m };
}
/** A ride told from start to drop-off with answer `index` (null: none), as index.js tells it. */
function tell(record, id, index) {
  const s = record.regular(id);
  const x = createRide({ id, step: s.step + 1, round: s.round, answers: s.answers, tripId: 't-' + id + s.n });
  boardRide(x);
  for (let i = 0; i < 300 && x.phase !== 'ask'; i++) stepRide(x, { p: 0.5, live: true }, 10);
  if (index !== null) answerRide(x, index);
  for (let i = 0; i < 300 && x.phase !== 'idle'; i++) stepRide(x, { p: 0.5, live: true }, 10);
  const out = finishRide(x);
  return { out, line: record.rode({ ...out, line: out.outro }) };
}

test('a new record: nobody met, nothing owed, three stories open', () => {
  const r = createRecord(memory());
  assert.equal(r.met(), false);
  assert.equal(r.gap(), 0);
  assert.equal(r.last(), null);
  assert.equal(r.hasOwed(), false);
  assert.deepEqual(r.totals(), { rides: 0, tips: 0, stories: 0, endings: 0, of: 6 });
  assert.deepEqual(openCast(r.states()).map((o) => o.id), ['wen', 'dot', 'skip']);
  assert.deepEqual(r.regular('wen'), { step: 0, round: 0, answers: [], quiet: [], endings: [], at: 0, n: 0 });
  assert.equal(r.regular('nobody'), undefined);
  assert.equal(createRecord(null).met(), false, 'no storage: the record lives in memory');
});

test('a ride moves the story on, owes its tip until it is booked, and resets the gap', () => {
  const store = memory(), r = createRecord(store);
  r.plain(); r.plain();
  assert.equal(r.gap(), 2);
  const { out, line } = tell(r, 'wen', 1);
  assert.deepEqual(line, { id: 'regular:wen:1', n: 1 });
  assert.equal(out.cents, 700);
  assert.deepEqual([r.gap(), r.last(), r.met()], [0, 'wen', true]);
  assert.deepEqual(r.regular('wen').answers, ['b']);
  assert.deepEqual(r.owed().map((o) => [o.id, o.cents, o.step, o.title]), [['regular:wen:1', 700, 1, 'Wen · ride 1 of 4']]);
  assert.equal(r.owed()[0].line, out.outro);
  assert.equal(r.isPaid('regular:wen:1'), false);
  assert.ok(r.booked('regular:wen:1'));
  assert.equal(r.booked('regular:wen:1'), false, 'booked once');
  assert.equal(r.hasOwed(), false);
  assert.ok(r.isPaid('regular:wen:1'));
  assert.equal(r.totals().tips, 700);
  assert.equal(r.rode({ ...out, line: out.outro }), null, 'the same ride again changes nothing');
  assert.equal(r.rode({ ...out, step: 3 }), null, 'not the next ride');
  assert.equal(r.rode({ ...out, step: 2, round: 1 }), null, 'not this round');
  assert.equal(r.rode({ ...out, id: 'nobody' }), null);
  assert.equal(r.rode({ ...out, step: 2, choice: 'c' }), null);
  assert.deepEqual(r.regular('wen').answers, ['b']);
  // (a ride that pays no tip, the meter run out: the story moves on, nothing is owed)
  const quiet = r.rode({ id: 'wen', step: 2, choice: 'a', cents: 0, title: 'Wen · ride 2 of 4' });
  assert.deepEqual(quiet, { id: 'regular:wen:2', n: 2 });
  assert.equal(r.hasOwed(), false);
  assert.ok(r.isPaid('regular:wen:2'));
});

test('a fare that went away moves nothing on, but the regular rests', () => {
  const r = createRecord(memory());
  r.plain(); r.plain(); r.plain();
  r.missed('dot');
  assert.deepEqual([r.gap(), r.last(), r.met(), r.regular('dot').step], [0, 'dot', false, 0]);
  r.missed('nobody');
  assert.equal(r.last(), 'dot');
});

test('each story to each ending through the record; the next regular joins when one ends', () => {
  for (const pattern of ['aaaa', 'bbbb', 'abab', 'baba']) {
    const r = createRecord(memory());
    for (const reg of CAST) {
      for (let step = 1; step <= RIDES; step++) {
        const { out, line } = tell(r, reg.id, pattern[step - 1] === 'a' ? 0 : 1);
        assert.ok(line, reg.id + ' ride ' + step);
        assert.equal(r.regular(reg.id).step, step);
        if (step === RIDES) assert.deepEqual(r.regular(reg.id).endings, [out.ending]);
      }
    }
    const want = pattern === 'aaaa' || pattern === 'baba' ? 'a' : 'b';
    for (const id of IDS) assert.deepEqual(r.regular(id).endings, [want], pattern + ' ' + id);
    assert.deepEqual(r.totals().stories, 6);
    assert.deepEqual(openCast(r.states()), []);
  }
  const r = createRecord(memory());
  for (let i = 0; i < RIDES; i++) tell(r, 'wen', 0);
  assert.deepEqual(openCast(r.states()).map((o) => o.id), ['dot', 'skip', 'rosa']);
});

test('ride again: a story told to its end starts over, its rides count on in the wallet, its endings stay', () => {
  const r = createRecord(memory());
  assert.equal(r.again('wen'), false, 'not before the story ends');
  for (let i = 0; i < RIDES; i++) tell(r, 'wen', 0);
  assert.deepEqual(r.regular('wen').endings, ['a']);
  assert.ok(r.again('wen'));
  assert.equal(r.again('wen'), false);
  assert.deepEqual([r.regular('wen').step, r.regular('wen').round, r.regular('wen').n], [0, 1, 4]);
  assert.ok(openCast(r.states()).some((o) => o.id === 'wen'));
  const lines = [];
  for (let i = 0; i < RIDES; i++) lines.push(tell(r, 'wen', 1).line.id);
  assert.deepEqual(lines, ['regular:wen:5', 'regular:wen:6', 'regular:wen:7', 'regular:wen:8']);
  assert.deepEqual(r.regular('wen').endings, ['a', 'b'], 'both endings now');
  assert.equal(r.totals().endings, 2);
  assert.equal(r.totals().stories, 1);
  assert.equal(r.rode({ id: 'wen', step: 5, round: 1, choice: 'a', cents: 500 }), null, 'no fifth ride');
});

test('pay once across a reload: owed before the wallet, paid after; a reload between the two pays nothing twice', async () => {
  const store = memory();
  const meter = createTaximeter(store, () => 'trip');
  let r = createRecord(store);
  tell(r, 'dot', 0);
  r.flush();
  // (the page closes before the tip is booked: the line is still owed after the reload)
  r = createRecord(store);
  assert.deepEqual(r.owed().map((o) => o.id), ['regular:dot:1']);
  const [line] = r.owed();
  await meter.adjust(line.id, line.cents);
  // (and closes again after the wallet took it, before the record said so)
  r = createRecord(store);
  assert.ok(r.hasOwed());
  const again = createTaximeter(store, () => 'trip');
  await again.adjust(line.id, line.cents);
  assert.ok(r.booked(line.id));
  r.flush();
  assert.equal(again.read().cents, line.cents, 'the wallet has the tip once');
  r = createRecord(store);
  assert.equal(r.hasOwed(), false);
  assert.ok(r.isPaid(line.id));
  assert.equal(r.totals().tips, line.cents);
  assert.deepEqual(r.regular('dot').answers, ['a']);
});

test('two tabs: neither undoes the other\'s rides, and a tip both see is paid once', async () => {
  const store = memory();
  const a = createRecord(store), b = createRecord(store);
  tell(a, 'wen', 0);
  a.flush();
  tell(b, 'dot', 1);
  b.flush();
  const both = createRecord(store);
  assert.deepEqual([both.regular('wen').step, both.regular('dot').step], [1, 1], 'both rides kept');
  assert.deepEqual(both.owed().map((o) => o.id).sort(), ['regular:dot:1', 'regular:wen:1']);
  // (tab a hears of tab b's write: the storage event)
  a.absorb(store.getItem(STORAGE_KEY));
  assert.equal(a.regular('dot').step, 1);
  // (both tabs book the same lines; the wallet pays each once)
  const m1 = createTaximeter(store), m2 = createTaximeter(store);
  for (const o of a.owed()) { await m1.adjust(o.id, o.cents); a.booked(o.id); }
  for (const o of both.owed()) { await m2.adjust(o.id, o.cents); both.booked(o.id); }
  const tips = regularOf('wen').rides[0].answers[0].tip + regularOf('dot').rides[0].answers[1].tip;
  assert.equal(createTaximeter(store).read().cents, tips);
  a.flush(); both.flush();
  const after = createRecord(store);
  assert.equal(after.hasOwed(), false);
  assert.equal(after.totals().tips, tips);
  // (the same regular moved on in both tabs: the story further on wins, a tie keeps the writer's own)
  const x = createRecord(memory()), y = createRecord(memory());
  tell(x, 'skip', 0);
  tell(y, 'skip', 1); tell(y, 'skip', 1);
  const merged = mergeRecords(x.raw(), y.raw());
  assert.deepEqual(merged.cast.skip.answers, ['b', 'b']);
  assert.equal(mergeRecords(y.raw(), x.raw()).cast.skip.answers.length, 2);
  assert.deepEqual(mergeRecords(cleanRecord(x.raw()), cleanRecord({ ...x.raw(), cast: { skip: { answers: ['a'], paid: {} } } })).cast.skip.answers, ['a']);
  // (the last regular and the gap come from the record with the later ride)
  const p = createRecord(memory()), q = createRecord(memory());
  tell(p, 'wen', 0); p.plain();
  tell(q, 'wen', 0); tell(q, 'dot', 0); q.plain(); q.plain(); q.plain();
  const m = mergeRecords(p.raw(), q.raw());
  assert.deepEqual([m.last, m.gap, m.serial], ['dot', 3, 2]);
});

test('a broken, foreign or old record never breaks the game', () => {
  const bad = ['{', 'null', '[]', '"text"', '42', JSON.stringify({ v: 2, cast: { wen: { answers: ['a'] } } }), JSON.stringify({ v: 1, cast: 'x', owed: 'y', gap: -4, last: 'nobody', serial: 'z' })];
  for (const text of bad) {
    const r = createRecord(memory({ [STORAGE_KEY]: text }));
    assert.deepEqual(r.totals(), { rides: 0, tips: 0, stories: 0, endings: 0, of: 6 }, text);
    assert.deepEqual([r.gap(), r.last(), r.met(), r.hasOwed()], [0, null, false, false], text);
    tell(r, 'wen', 0);
    r.flush();
  }
  const odd = cleanRecord({
    v: 1, gap: 3.5, last: 'dot', serial: 1,
    cast: {
      wen: { round: -1, answers: ['a', 'b', 'x', 'a'], quiet: 'yes', endings: ['c', 'a', 'a'], at: 9, paid: { 1: 500, 2: -3, 9: 500, x: 1, 3: 1e12 } },
      dot: { round: 2.5, answers: ['a', 'a', 'b', 'b', 'a', 'a'], quiet: [true, 1, false], endings: null, paid: [] },
      skip: { answers: ['b', 'a'], quiet: [true, true] },
      nobody: { answers: ['a'] },
    },
    owed: [
      { id: 'regular:wen:1', cents: 500 }, { id: 'regular:wen:3', cents: 600, title: 'x'.repeat(300) }, { id: 'regular:wen:3', cents: 600 },
      { id: 'regular:nobody:1', cents: 600 }, { id: 'request:abc', cents: 600 }, { id: 'regular:dot:2', cents: 0 }, { id: 'regular:dot:2', cents: 2.5 }, null, 7,
    ],
  });
  assert.deepEqual(odd.cast.wen.answers, ['a', 'b'], 'answers up to the first bad one');
  assert.deepEqual(odd.cast.wen.quiet, [false, false]);
  assert.deepEqual(odd.cast.wen.endings, ['a']);
  assert.deepEqual(odd.cast.wen.paid, { 1: 500 }, 'paid lines of this story only, with sane cents');
  assert.deepEqual([odd.cast.wen.round, odd.cast.dot.round], [0, 0]);
  assert.deepEqual(odd.cast.dot.answers, ['a', 'a', 'b', 'b'], 'four rides at most');
  assert.deepEqual(odd.cast.dot.quiet, [false, false, false, false], 'a quiet mark only on the quiet answer');
  assert.deepEqual(odd.cast.dot.endings, ['b'], 'a story told to its end has its ending');
  assert.deepEqual(odd.cast.skip.quiet, [true, false]);
  assert.equal(odd.cast.nobody, undefined);
  assert.equal(odd.serial, 9, 'never behind a regular\'s last ride');
  assert.deepEqual([odd.gap, odd.last], [0, 'dot']);
  assert.deepEqual(odd.owed.map((o) => o.id), ['regular:wen:3'], 'not paid, not twice, not foreign, a real tip');
  assert.equal(odd.owed[0].title.length, 80);
  // (a storage that throws, on read or on write)
  const throwing = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('full'); } };
  const r = createRecord(throwing);
  tell(r, 'wen', 0);
  assert.doesNotThrow(() => r.flush());
  assert.equal(r.regular('wen').step, 1, 'lives on in memory');
  const full = memory();
  full.setItem = () => { throw new Error('full'); };
  const s = createRecord(full);
  tell(s, 'skip', 0);
  assert.doesNotThrow(() => s.flush());
  assert.doesNotThrow(() => s.absorb('{'));
  assert.doesNotThrow(() => s.absorb(null));
});

test('lists stay small, and the record is plain JSON', () => {
  const r = createRecord(memory());
  for (const id of IDS.slice(0, 3)) for (let i = 0; i < RIDES; i++) tell(r, id, 0);
  for (const id of IDS.slice(3)) for (let i = 0; i < RIDES; i++) tell(r, id, 1);
  assert.equal(r.owed().length, KEEP_OWED, 'the oldest owed lines give way');
  const raw = r.raw();
  assert.ok(JSON.stringify(raw).length < 6000, JSON.stringify(raw).length + ' bytes');
  assert.deepEqual(cleanRecord(raw), raw, 'a clean record stays as it is');
  assert.deepEqual(parseLine(lineId('marcus', 12)), { rid: 'marcus', n: 12 });
  for (const id of ['regular:wen:0', 'regular:nobody:1', 'request:x', 'regular:wen:x', null, 5]) assert.equal(parseLine(id), null);
  assert.ok(MAX_ROUND >= 9);
});
