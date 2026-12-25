// The cold chain record: the serial never repeats, the starter's $6 and the pay are owed until booked and paid once
// across a reload, the bests, the runs of the day (a repeat pays less, a new day starts again), and a broken record
// made safe.
import assert from 'node:assert/strict';
import test from 'node:test';
import { KEEP_BOOKED, STORAGE_KEY, cleanRecord, createRecord } from './record.mjs';
import { endRun, startRun } from './runs.mjs';

function memory(text = null) {
  const store = new Map(text === null ? [] : [[STORAGE_KEY, text]]);
  return { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), text: () => store.get(STORAGE_KEY) };
}
const DAY = 20811;
/** A run of kind `id` judged: delivered with `inBand` of the run in its band, or lost. */
function finish(rec, id, { day = DAY, inBand = 1, seconds = 200, delivered = true, why = null } = {}) {
  const b = rec.begin(id, day);
  const s = startRun(id, { serial: b.serial, repeat: b.repeat });
  s.ticks = seconds * 60; s.good = Math.round(s.ticks * inBand);
  const r = endRun(s, { delivered, why });
  return { b, r, judged: rec.judged(r, day) };
}

test('a run: the serial, the starter\u2019s price owed at once, the pay owed at the end, each booked once', () => {
  const storage = memory(), rec = createRecord(storage);
  const b = rec.begin('dough', DAY);
  assert.deepEqual(b, { serial: 1, repeat: 0, first: true });
  assert.deepEqual(rec.owed(), [{ id: 'cold:dough-1-buy', cents: -600 }]);
  rec.flush();
  const s = startRun('dough', { serial: 1 }); s.ticks = 12000; s.good = 12000;
  const r = endRun(s, { delivered: true });
  assert.equal(rec.judged(r, DAY), true);
  assert.equal(rec.judged(r, DAY), false, 'an end told twice');
  assert.deepEqual(rec.owed(), [{ id: 'cold:dough-1-buy', cents: -600 }, { id: 'cold:dough-1', cents: 9000 }]);
  assert.equal(rec.booked('cold:dough-1-buy'), true);
  assert.equal(rec.booked('cold:dough-1-buy'), false);
  assert.equal(rec.booked('cold:nowhere-9'), false);
  rec.flush();
  // a reload: the pay still owed, the price not again, the next run a new serial and no longer the first
  const again = createRecord(storage);
  assert.deepEqual(again.owed(), [{ id: 'cold:dough-1', cents: 9000 }]);
  assert.equal(again.isBooked('cold:dough-1-buy'), true);
  assert.equal(again.judged(r, DAY), false, 'owed is judged');
  again.booked('cold:dough-1');
  assert.equal(again.judged(r, DAY), false, 'booked is judged');
  assert.equal(again.hasOwed(), false);
  assert.deepEqual(again.begin('dough', DAY), { serial: 2, repeat: 1, first: false });
  assert.equal(again.begin('nowhere', DAY), null);
  assert.deepEqual(again.run('dough'), { started: 2, delivered: 1, lost: 0, best: 100, bestGrade: 'A', fastest: 200, cents: 9000, near: false });
  assert.deepEqual(again.totals(), { started: 2, delivered: 1, lost: 0, cents: 9000, kinds: 1 });
  // (the chips cost nothing: no price line)
  const c = again.begin('bricks', DAY);
  assert.equal(again.owed().some((o) => o.id === 'cold:bricks-' + c.serial + '-buy'), false);
});

test('the runs of the day: the second and third pay less, a new day starts again; a lost run counts for nothing', () => {
  const rec = createRecord(null);
  const one = finish(rec, 'bricks'), two = finish(rec, 'bricks'), three = finish(rec, 'bricks'), four = finish(rec, 'bricks');
  assert.deepEqual([one.b.repeat, two.b.repeat, three.b.repeat, four.b.repeat], [0, 1, 2, 3]);
  assert.deepEqual([one.r.cents, two.r.cents, three.r.cents, four.r.cents], [9000, 6800, 4500, 4500]);
  assert.equal(rec.doneToday('bricks', DAY), 4);
  assert.equal(rec.doneToday('dough', DAY), 0, 'the other run has its own count');
  const lost = finish(rec, 'bricks', { delivered: false, why: 'ruined' });
  assert.equal(lost.judged, true);
  assert.equal(lost.r.cents, 0);
  assert.equal(rec.judged(lost.r, DAY), false, 'a lost run told twice');
  assert.equal(rec.doneToday('bricks', DAY), 4, 'a lost run is not a repeat');
  assert.equal(rec.run('bricks').lost, 1);
  assert.equal(finish(rec, 'bricks', { delivered: false, why: 'left' }).judged, true);
  assert.equal(rec.run('bricks').lost, 1, 'the player let it go: not lost');
  // the next day
  const next = finish(rec, 'bricks', { day: DAY + 1 });
  assert.equal(next.b.repeat, 0);
  assert.equal(next.r.cents, 9000);
  assert.equal(rec.doneToday('bricks', DAY), 0, 'yesterday is gone');
  assert.equal(rec.doneToday('bricks', DAY + 1), 1);
  // the best is the best points, the fastest the fastest delivery
  finish(rec, 'dough', { inBand: 0.5, seconds: 500 });
  finish(rec, 'dough', { inBand: 0.9, seconds: 320 });
  finish(rec, 'dough', { inBand: 0.6, seconds: 290 });
  const d = rec.run('dough');
  assert.equal(d.best, 93);
  assert.equal(d.bestGrade, 'A');
  assert.equal(d.fastest, 290);
  assert.equal(rec.nearShown('dough'), false);
  rec.showNear('dough');
  assert.equal(rec.nearShown('dough'), true);
  assert.equal(rec.nearShown('bricks'), false);
});

test('a broken record is made safe: bad lines dropped, numbers zero, the serial never goes back', () => {
  for (const text of ['{', '[]', 'null', '{"v":2,"serial":40}', '"text"']) {
    const rec = createRecord(memory(text));
    assert.deepEqual(rec.totals(), { started: 0, delivered: 0, lost: 0, cents: 0, kinds: 0 }, text);
    assert.equal(rec.begin('dough', DAY).serial, 1, text);
  }
  const r = cleanRecord({
    v: 1, serial: -3,
    runs: { dough: { started: 2, delivered: 9, lost: 5, best: 140, fastest: -1, cents: 1e300, near: 1 }, nowhere: { started: 5 } },
    today: { day: 'today', dough: 3 },
    booked: ['cold:dough-7', 'viewer:coit-1', 12, 'cold:dough-8-buy'],
    owed: [
      { id: 'cold:dough-7', cents: 500 }, // (booked already)
      { id: 'cold:dough-9', cents: 500 },
      { id: 'cold:dough-9-buy', cents: -600 },
      { id: 'cold:dough-10-buy', cents: 600 }, // (the price is never paid out)
      { id: 'cold:bricks-11-buy', cents: -600 }, // (the chips have no price)
      { id: 'cold:bricks-12', cents: 9100 }, // (more than a run pays)
      { id: 'cold:bricks-13', cents: 0 },
      { id: 'cold:dough-x', cents: 100 },
      null,
    ],
    judged: ['cold:bricks-30', 'cold:bricks-31-buy', 7],
  });
  assert.deepEqual(r.owed, [{ id: 'cold:dough-9', cents: 500 }, { id: 'cold:dough-9-buy', cents: -600 }]);
  assert.deepEqual(r.booked, ['cold:dough-7', 'cold:dough-8-buy']);
  assert.deepEqual(r.judged, ['cold:bricks-30']);
  assert.equal(r.serial, 30, 'past every serial ever handed out');
  assert.deepEqual(r.runs.dough, { started: 2, delivered: 2, lost: 0, best: 100, bestGrade: 'A', fastest: 0, cents: 0, near: false });
  assert.equal(r.runs.nowhere, undefined);
  assert.deepEqual(r.today, { day: 0, dough: 0, bricks: 0 });
  // the booked list is kept short
  const many = cleanRecord({ v: 1, booked: Array.from({ length: 300 }, (_, i) => 'cold:bricks-' + (i + 1)) });
  assert.equal(many.booked.length, KEEP_BOOKED);
  assert.equal(many.serial, 300);
  // a storage that throws: the record lives on in memory
  const broken = { getItem: () => { throw new Error('no'); }, setItem: () => { throw new Error('full'); } };
  const rec = createRecord(broken);
  rec.begin('dough', DAY);
  assert.equal(rec.dirty(), true);
  rec.flush();
  assert.equal(rec.dirty(), false);
  assert.equal(rec.owed().length, 1);
});
