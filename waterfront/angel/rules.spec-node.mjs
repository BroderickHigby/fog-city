// The angel stakes' rules: the deal flow day by day, a stake from the click to its end, buzz from what the player does
// in the startup's district, the notes a game day may tell, a player away for weeks, a clock that went back, and a
// broken record.
import assert from 'node:assert/strict';
import test from 'node:test';
import { BUZZ_MAX, LEN, payout, placesOf, storyOf } from './deals.mjs';
import { BACK_DAYS, CATCH_UP, DEALS, MAX_STAKES, NOTES_A_DAY, PAST, addBuzz, beginStake, bookingId, canBuzz, canStake, confirmStake, dropStake, exitPaid,
  freshRecord, nextNote, owed, paperOf, readRecord, toDay, toldOf } from './rules.mjs';

const places = placesOf([]);
const DAY0 = 20_445;
const started = (seed = 7) => { const r = freshRecord(seed); toDay(r, DAY0, places); return r; };
/** Stake the first open deal the filter likes, and confirm it as the wallet would. */
function stakeOne(rec, like = () => true) {
  const deal = rec.deals.find(like);
  assert.ok(deal, 'a deal to stake');
  assert.ok(canStake(rec, deal.id, 1e9).ok);
  beginStake(rec, deal.id);
  confirmStake(rec, deal.id);
  return rec.stakes.find((s) => s.id === deal.id);
}
const roundTrip = (rec) => readRecord(JSON.stringify(rec), 99);

test('the first day opens 8 deals; every day after keeps 6 to 10 open, each for 3 or 4 days, and no number twice', () => {
  const rec = freshRecord(7);
  assert.deepEqual(toDay(rec, DAY0, places), []);
  assert.equal(rec.day, DAY0);
  assert.equal(rec.deals.length, DEALS.start);
  const ids = new Set(rec.deals.map((d) => d.id));
  for (let d = DAY0 + 1; d <= DAY0 + 60; d++) {
    toDay(rec, d, places);
    assert.ok(rec.deals.length >= DEALS.min && rec.deals.length <= DEALS.max, d + ': ' + rec.deals.length);
    for (const x of rec.deals) {
      assert.ok(x.opened <= d && x.closes >= d, x.id);
      ids.add(x.id);
    }
    assert.equal(new Set(rec.deals.map((x) => x.name)).size, rec.deals.length, 'no name twice among the open deals');
  }
  assert.equal(ids.size, rec.serial);
  assert.equal(rec.seen, rec.serial);
  assert.ok(rec.serial > 8 + 60 * 2 - 10, 'two or three new deals a day: ' + rec.serial);
  // (a day already lived does nothing)
  const before = JSON.stringify(rec);
  assert.deepEqual(toDay(rec, DAY0 + 60, places), []);
  assert.equal(JSON.stringify(rec), before);
});

test('a stake: the balance covers it, never in debt, four at most; it leaves the deal flow and its line is pending until the wallet has it', () => {
  const rec = started();
  const d = rec.deals[0];
  assert.deepEqual(canStake(rec, d.id, d.price - 100), { ok: false, reason: 'money', short: 100 });
  assert.equal(canStake(rec, d.id, -5000).reason, 'debt');
  assert.equal(canStake(rec, 'nope-1', 1e9).reason, 'closed');
  assert.ok(canStake(rec, d.id, d.price).ok, 'exactly enough');
  const s = beginStake(rec, d.id);
  assert.equal(s.state, 'pending');
  assert.ok(!rec.deals.some((x) => x.id === d.id));
  assert.deepEqual(rec.pending, [{ id: 'angel:' + d.id + ':stake', kind: 'stake', deal: d.id, cents: -d.price }]);
  assert.equal(canStake(rec, d.id, 1e9).reason, 'staked');
  assert.equal(rec.totals.in, 0, 'nothing counted before the wallet has it');
  confirmStake(rec, d.id);
  assert.equal(s.state, 'open');
  assert.deepEqual(rec.pending, []);
  assert.equal(rec.totals.in, d.price);
  assert.equal(confirmStake(rec, d.id), null, 'once');
  for (let i = 1; i < MAX_STAKES; i++) stakeOne(rec);
  assert.equal(rec.stakes.length, MAX_STAKES);
  assert.equal(canStake(rec, rec.deals[0].id, 1e9).reason, 'full');
});

test('a stake the wallet never took is dropped: nothing counted, the deal is back while its round is open', () => {
  const rec = started();
  const d = rec.deals[2];
  beginStake(rec, d.id);
  assert.ok(dropStake(rec, d.id));
  assert.deepEqual(rec.stakes, []);
  assert.deepEqual(rec.pending, []);
  assert.ok(rec.deals.some((x) => x.id === d.id));
  assert.equal(rec.totals.in, 0);
  assert.equal(dropStake(rec, d.id), false);
});

test('a stake tells its story day by day and ends on its last day: the exit is owed once, then paid once', () => {
  for (let seed = 1; seed <= 40; seed++) {
    const rec = started(seed);
    const s = stakeOne(rec);
    const story = s.steps.map((x) => x.day);
    const told = [];
    let end = null;
    for (let day = 1; day <= LEN.max + 1 && !end; day++) {
      for (const x of toDay(rec, DAY0 + day, places)) {
        if (x.deal !== s.id) continue;
        if (x.type === 'step') told.push(day);
        else end = { day, ...x };
      }
    }
    assert.ok(end, 'the stake ended');
    assert.equal(end.day, s.len);
    assert.deepEqual(told, story.slice(0, -1));
    assert.ok(!rec.stakes.some((x) => x.id === s.id));
    const past = rec.past[0];
    assert.equal(past.id, s.id);
    const cents = payout(s);
    assert.equal(past.cents, cents);
    if (s.fate === 'fold') {
      assert.equal(end.type, 'fold');
      assert.equal(end.cents, 0);
      assert.deepEqual(owed(rec), []);
      assert.equal(rec.totals.folds, 1);
    } else {
      assert.equal(end.type, 'exit');
      assert.equal(end.id, bookingId(s.id, 'exit'));
      assert.ok(end.xp >= 25 && end.xp <= 250);
      assert.deepEqual(owed(rec), [{ id: 'angel:' + s.id + ':exit', deal: s.id, cents }]);
      assert.equal(rec.totals.out, 0);
      assert.ok(exitPaid(rec, end.id));
      assert.equal(exitPaid(rec, end.id), false, 'paid once');
      assert.equal(rec.totals.out, cents);
      assert.ok(rec.past[0].paid);
    }
  }
});

test('buzz: something done in the district adds one point a day to each open stake there, three at most; the exit pays more', () => {
  const rec = started(11);
  const s = stakeOne(rec);
  const other = stakeOne(rec, (d) => d.district !== s.district);
  assert.ok(canBuzz(rec, s.district));
  assert.deepEqual(addBuzz(rec, s.district).map((x) => x.deal), [s.id]);
  assert.equal(s.buzz, 1);
  assert.deepEqual(addBuzz(rec, s.district), [], 'one point a day');
  assert.ok(!canBuzz(rec, s.district));
  assert.equal(other.buzz, 0, 'another district is not talked up');
  assert.deepEqual(addBuzz(rec, 'nowhere'), []);
  // (a long story: buzz every day until three)
  rec.stakes.find((x) => x.id === s.id).len = LEN.max;
  for (let day = 1; day <= 4; day++) { s.age = 0; s.told = 0; rec.day = DAY0 + day; addBuzz(rec, s.district); }
  assert.equal(s.buzz, BUZZ_MAX);
  const plain = payout({ ...s, buzz: 0 });
  assert.ok(s.fate === 'fold' ? payout(s) === 0 : payout(s) > plain);
});

test('a headline after buzz is about the riders, unless the news is bad; the paper value counts the buzz', () => {
  let seen = 0;
  for (let seed = 1; seed <= 60 && seen < 5; seed++) {
    const rec = started(seed);
    const s = stakeOne(rec);
    if (s.steps.length < 3) continue;
    addBuzz(rec, s.district);
    const step = s.steps[0];
    const before = step.beat;
    toDay(rec, DAY0 + 1, places);
    if (before === 'worry') { assert.equal(s.steps[0].beat, 'worry'); continue; }
    assert.equal(s.steps[0].beat, 'buzz');
    assert.ok(/[Rr]iders/.test(s.steps[0].title + s.steps[0].line), s.steps[0].title);
    assert.equal(s.buzzTold, 1);
    assert.equal(paperOf(s), Math.round((s.price * (s.steps[0].mark + 1 * { pre: 0.15, seed: 0.1, a: 0.07, b: 0.05 }[s.round])) / 100) * 100);
    seen++;
  }
  assert.ok(seen >= 3);
});

test('away for weeks: at most a week is lived at once, every stake ends with its story told, the deal flow starts again', () => {
  const rec = started(5);
  const a = stakeOne(rec), b = stakeOne(rec);
  const said = toDay(rec, DAY0 + 40, places);
  assert.deepEqual(rec.stakes, []);
  for (const s of [a, b]) {
    const mine = said.filter((x) => x.deal === s.id);
    assert.equal(mine.filter((x) => x.type === 'step').length, s.steps.length - 1);
    assert.equal(mine.filter((x) => x.type !== 'step').length, 1);
  }
  for (const d of rec.deals) assert.ok(d.opened > DAY0 + 40 - CATCH_UP && d.closes >= DAY0 + 40);
  assert.ok(rec.deals.length >= DEALS.min);
  // (the news lived while away is today's news)
  for (const n of rec.news) assert.equal(n.day, DAY0 + 40);
});

test('a clock that went back: a day or two waits for the day it had; more is believed; nothing told is told again', () => {
  const rec = started(3);
  const s = stakeOne(rec);
  toDay(rec, DAY0 + 1, places);
  const told = s.told, age = s.age;
  assert.deepEqual(toDay(rec, DAY0 - 1, places), []);
  assert.equal(rec.day, DAY0 + 1, 'waits');
  assert.deepEqual(toDay(rec, DAY0 + 1, places), []);
  assert.deepEqual(toDay(rec, DAY0 - 1 - BACK_DAYS, places), []);
  assert.equal(rec.day, DAY0 - 1 - BACK_DAYS, 'believed');
  assert.equal(s.told, told); assert.equal(s.age, age);
  toDay(rec, DAY0 - BACK_DAYS, places);
  assert.equal(s.age, age + 1, 'the story goes on from where it was');
});

test('notes: at most two a game day, the biggest first; more news than notes is told in numbers first; a new day starts again', () => {
  const rec = started(21);
  rec.news = [
    { id: 'a', kind: 'step', day: DAY0, title: 'A pivots', line: 'x', tone: 'mint', glyph: 'A', cents: 0, weight: 1 },
    { id: 'b', kind: 'exit', day: DAY0, title: 'B is acquired', line: 'y +$800', tone: 'mint', glyph: 'B', cents: 80_000, weight: 3.008 },
    { id: 'c', kind: 'fold', day: DAY0, title: 'C folds', line: 'z', tone: 'coral', glyph: 'C', cents: 0, weight: 2 },
  ];
  const first = nextNote(rec, DAY0);
  assert.equal(first.title, 'Your startups: 1 exit, 1 fold, 1 headline');
  assert.equal(first.line, '+$800 paid. The news is on the Portfolio page.');
  const second = nextNote(rec, DAY0);
  assert.equal(second.title, 'B is acquired');
  assert.equal(nextNote(rec, DAY0), null);
  assert.deepEqual(rec.noted, { day: DAY0, n: NOTES_A_DAY });
  // (two news or fewer: each its own note)
  rec.news = [{ id: 'c', kind: 'fold', day: DAY0 + 1, title: 'C folds', line: 'z', tone: 'coral', glyph: 'C', cents: 0, weight: 2 }];
  assert.equal(nextNote(rec, DAY0 + 1).title, 'C folds');
  assert.equal(nextNote(rec, DAY0 + 1), null);
  // (yesterday's news is not told today)
  rec.news = [{ id: 'd', kind: 'step', day: DAY0 + 1, title: 'D', line: '', tone: 'gold', glyph: 'D', cents: 0, weight: 1 }];
  assert.equal(nextNote(rec, DAY0 + 2), null);
});

test('the news of real days: told headlines, endings with their money, and a fold says what was lost', () => {
  const rec = started(8);
  for (let i = 0; i < MAX_STAKES; i++) stakeOne(rec);
  const kinds = new Set();
  for (let day = 1; day <= LEN.max; day++) {
    toDay(rec, DAY0 + day, places);
    for (const n of rec.news) {
      kinds.add(n.kind);
      assert.equal(n.day, DAY0 + day);
      if (n.kind === 'exit') assert.match(n.line, /\+\$[\d,]+$/);
      if (n.kind === 'fold') assert.match(n.line, /Your \$[\d,]+ is gone\.$/);
    }
    let notes = 0;
    while (nextNote(rec, DAY0 + day)) notes++;
    assert.ok(notes <= NOTES_A_DAY);
  }
  assert.ok(kinds.has('step'));
});

test('the record: a round trip keeps everything; anything broken starts fresh and never throws; a broken story keeps the money', () => {
  const rec = started(4);
  const s = stakeOne(rec);
  beginStake(rec, rec.deals[0].id);
  toDay(rec, DAY0 + 1, places);
  assert.deepEqual(roundTrip(rec), rec);
  for (const raw of [null, '', 'not json', '{', 'null', '[]', '42', '"angel"', '{}', '{"v":2,"key":"abc"}', '{"v":1}', '{"v":1,"key":"NO SPACES"}', '{"v":1,"key":5}',
    JSON.stringify({ v: 1, key: 'abc', day: 'x', serial: -3, deals: 'no', stakes: [{}, null, 5], past: [{ id: 1 }], pending: [{ id: 'gig:1', kind: 'exit', cents: 5 }], news: [{}], noted: 4, totals: { in: -5 }, recent: [1] })]) {
    const r = readRecord(raw, 77);
    assert.equal(r.v, 1);
    assert.ok(Array.isArray(r.deals) && Array.isArray(r.stakes) && Array.isArray(r.past) && Array.isArray(r.pending));
    assert.ok(r.totals.in >= 0);
    toDay(r, DAY0, places);
    assert.ok(r.deals.length >= DEALS.min);
  }
  // (a stake whose story broke: the stake stays, a story is written again from its deal)
  const broken = JSON.parse(JSON.stringify(rec));
  broken.stakes[0].steps = [{ day: 'x' }];
  const back = readRecord(JSON.stringify(broken), 1);
  assert.equal(back.stakes[0].id, s.id);
  assert.deepEqual(back.stakes[0].steps.map((x) => x.day), storyOf(s).map((x) => x.day));
  // (a broken deal is left out, the rest kept; a pending line for nothing is dropped; a number is never used twice)
  const bad = JSON.parse(JSON.stringify(rec));
  bad.deals[1].price = 99_999_999;
  bad.pending.push({ id: 'angel:zzz-999:exit', kind: 'exit', deal: 'zzz-999', cents: 500 });
  bad.serial = 0;
  const kept = readRecord(JSON.stringify(bad), 1);
  assert.equal(kept.deals.length, rec.deals.length - 1);
  assert.ok(!kept.pending.some((p) => p.deal === 'zzz-999'));
  assert.ok(kept.serial >= Math.max(...rec.deals.map((d) => d.n), ...rec.stakes.map((d) => d.n)));
  assert.ok(PAST >= 10);
});

test('what the page reads: told headlines newest first, the paper value before any news is the stake', () => {
  const rec = started(9);
  const s = stakeOne(rec);
  assert.equal(paperOf(s), s.price);
  assert.deepEqual(toldOf(s), []);
  toDay(rec, DAY0 + 1, places);
  assert.equal(toldOf(s)[0].day, 1);
  assert.equal(toldOf(s).length, s.told);
});
