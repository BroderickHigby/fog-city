import test from 'node:test';
import assert from 'node:assert/strict';
import { addDays } from './day.mjs';
import { createStreak, STREAK_KEY, STREAK_REWARDS, UNLOCKS_KEY } from './streak.mjs';

/** A storage on a Map, a clock that the spec sets, and a streak on both. */
function setup(day = '2026-12-01', saved = new Map()) {
  const storage = {
    getItem: (key) => (saved.has(key) ? saved.get(key) : null),
    setItem: (key, text) => void saved.set(key, String(text)),
  };
  // 20:00 UTC is noon in San Francisco in winter and 13:00 in summer: well inside the day.
  const clock = { day, ms: null };
  const now = () => clock.ms ?? Date.parse(clock.day + 'T20:00:00Z');
  const open = () => createStreak({ storage, now });
  const stored = () => JSON.parse(saved.get(STREAK_KEY));
  const unlocks = () => JSON.parse(saved.get(UNLOCKS_KEY));
  return { saved, storage, clock, now, open, stored, unlocks, streak: open() };
}

/** Finishes the shift once a day for `count` days in a row, starting on the clock's day. */
function playDays(run, count, total = 1000) {
  const results = [];
  for (let i = 0; i < count; i++) {
    if (i) run.clock.day = addDays(run.clock.day, 1);
    results.push(run.streak.finish({ total }));
  }
  return results;
}

test('store keys and the reward days', () => {
  assert.equal(STREAK_KEY, 'fog-city-daily.v1');
  assert.equal(UNLOCKS_KEY, 'fog-city-unlocks.v1');
  assert.deepEqual(STREAK_REWARDS.map((reward) => reward.day), [3, 7, 14, 30]);
  assert.ok(STREAK_REWARDS.every((reward) => Number.isSafeInteger(reward.bonusCents) && reward.bonusCents > 0));
  assert.equal(new Set(STREAK_REWARDS.map((reward) => reward.unlock.kind + ':' + reward.unlock.id)).size, 4);
  assert.throws(() => createStreak({ storage: null }), TypeError);
});

test('a new player has no streak and 30 empty days of history', () => {
  const run = setup();
  const state = run.streak.state();
  assert.equal(state.day, '2026-12-01');
  assert.equal(state.streak, 0);
  assert.equal(state.longest, 0);
  assert.equal(state.todayBest, null);
  assert.equal(state.history.length, 30);
  assert.equal(state.history[0].day, '2026-11-02');
  assert.equal(state.history[29].day, '2026-12-01');
  assert.ok(state.history.every((row) => !row.played && row.total === null && row.best === null && row.rank === null));
  assert.equal(run.saved.size, 0, 'state() writes nothing');
});

test('consecutive days raise the streak', () => {
  const run = setup('2026-12-29');
  const results = playDays(run, 5);
  assert.deepEqual(results.map((result) => result.streak), [1, 2, 3, 4, 5]);
  assert.deepEqual(results.map((result) => result.day), ['2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02']);
  assert.ok(results.every((result) => result.counted && !result.clockBack));
  const state = run.streak.state();
  assert.equal(state.streak, 5);
  assert.equal(state.longest, 5);
  assert.equal(state.todayBest, 1000);
  assert.deepEqual(state.history.slice(-6).map((row) => row.played), [false, true, true, true, true, true]);
  // (the next day, before it is played: yesterday's streak is still alive)
  run.clock.day = '2027-01-03';
  assert.equal(run.streak.state().streak, 5);
  assert.equal(run.streak.state().todayBest, null);
});

test('the day is the San Francisco day, also across the daylight-saving change days', () => {
  // One second before and one second after a San Francisco midnight are two days in a row.
  const run = setup();
  run.clock.ms = Date.parse('2026-03-08T08:00:00Z') - 1000;
  assert.equal(run.streak.finish({ total: 1 }).day, '2026-03-07');
  run.clock.ms = Date.parse('2026-03-08T08:00:00Z') + 1000;
  assert.deepEqual(run.streak.finish({ total: 1 }).streak, 2);
  // The 23-hour day ends at 07:00 UTC: one second later is the next day.
  run.clock.ms = Date.parse('2026-03-09T07:00:00Z') + 1000;
  const third = run.streak.finish({ total: 1 });
  assert.equal(third.day, '2026-03-09');
  assert.equal(third.streak, 3);
  // The 25-hour day of the autumn: its first and its last second count as one day.
  const autumn = setup();
  autumn.clock.ms = Date.parse('2026-11-01T07:00:00Z') + 1000;
  assert.equal(autumn.streak.finish({ total: 1 }).streak, 1);
  autumn.clock.ms = Date.parse('2026-11-02T08:00:00Z') - 1000;
  const late = autumn.streak.finish({ total: 1 });
  assert.equal(late.day, '2026-11-01');
  assert.equal(late.counted, false);
  assert.equal(late.streak, 1);
  autumn.clock.ms = Date.parse('2026-11-02T08:00:00Z') + 1000;
  assert.equal(autumn.streak.finish({ total: 1 }).streak, 2);
});

test('a missed day sets the streak to 0', () => {
  const run = setup('2026-12-01');
  playDays(run, 2);
  run.clock.day = '2026-12-03'; // not played
  assert.equal(run.streak.state().streak, 2);
  run.clock.day = '2026-12-04';
  const state = run.streak.state();
  assert.equal(state.streak, 0);
  assert.equal(state.longest, 2);
  assert.equal(state.todayBest, null);
  const back = run.streak.finish({ total: 700 });
  assert.equal(back.counted, true);
  assert.equal(back.streak, 1);
  assert.equal(back.longest, 2);
  assert.deepEqual(run.streak.state().history.slice(-4).map((row) => row.played), [true, true, false, true]);
});

test('two finishes on one day count once', () => {
  const run = setup('2026-12-01');
  playDays(run, 2, 500);
  run.clock.day = '2026-12-03';
  const first = run.streak.finish({ total: 900, rank: 12 });
  const second = run.streak.finish({ total: 400 });
  const third = run.streak.finish({ total: 1200, rank: 5 });
  assert.deepEqual([first.counted, second.counted, third.counted], [true, false, false]);
  assert.deepEqual([first.streak, second.streak, third.streak], [3, 3, 3]);
  assert.deepEqual([first.todayBest, second.todayBest, third.todayBest], [900, 900, 1200]);
  // (the day-3 reward comes with the first finish only)
  assert.deepEqual([first.bonusCents, second.bonusCents, third.bonusCents], [STREAK_REWARDS[0].bonusCents, 0, 0]);
  assert.equal(run.streak.state().streak, 3);
  assert.equal(run.streak.state().longest, 3);
  // The day keeps the latest total, the best total and the latest known rank.
  assert.deepEqual(run.stored().days['2026-12-03'], { total: 1200, best: 1200, rank: 5 });
  run.streak.finish({ total: 100 });
  assert.deepEqual(run.stored().days['2026-12-03'], { total: 100, best: 1200, rank: 5 });
  assert.deepEqual(run.streak.state().history.at(-1), { day: '2026-12-03', played: true, total: 100, best: 1200, rank: 5 });
  assert.equal(Object.keys(run.stored().days).length, 3);
});

test('a device clock that moves back does not add days', () => {
  const run = setup('2026-12-01');
  playDays(run, 3);
  const before = run.saved.get(STREAK_KEY);
  // Back to a day before the game was ever played.
  run.clock.day = '2026-11-20';
  const early = run.streak.finish({ total: 9999 });
  assert.equal(early.counted, false);
  assert.equal(early.clockBack, true);
  assert.equal(early.streak, 3);
  assert.equal(early.bonusCents, 0);
  assert.equal(run.saved.get(STREAK_KEY), before, 'nothing is booked');
  assert.equal(run.streak.state().streak, 3);
  assert.equal(run.streak.state().todayBest, null);
  // Back to a day that was played: its best does not change either.
  run.clock.day = '2026-12-02';
  const replay = run.streak.finish({ total: 9999 });
  assert.equal(replay.clockBack, true);
  assert.equal(replay.todayBest, 1000);
  assert.equal(run.saved.get(STREAK_KEY), before);
  // The clock is right again: the same day counts once, the next day goes on from 3.
  run.clock.day = '2026-12-03';
  assert.equal(run.streak.finish({ total: 1 }).counted, false);
  run.clock.day = '2026-12-04';
  const next = run.streak.finish({ total: 1 });
  assert.equal(next.streak, 4);
  assert.equal(Object.keys(run.stored().days).length, 4);
});

test('a clock moved back cannot fill in a missed day', () => {
  const run = setup('2026-12-01');
  run.streak.finish({ total: 1 });
  run.clock.day = '2026-12-03'; // the 2nd was missed
  assert.equal(run.streak.finish({ total: 1 }).streak, 1);
  run.clock.day = '2026-12-02';
  const filled = run.streak.finish({ total: 1 });
  assert.equal(filled.counted, false);
  assert.equal(filled.clockBack, true);
  run.clock.day = '2026-12-03';
  assert.equal(run.streak.state().streak, 1);
  assert.deepEqual(Object.keys(run.stored().days), ['2026-12-01', '2026-12-03']);
  assert.equal(run.stored().longest, 1);
});

test('serverDay, when given, is the truth', () => {
  // The device clock is a week behind: the server's day is booked.
  const run = setup('2026-11-24');
  const first = run.streak.finish({ total: 10, serverDay: '2026-12-01' });
  assert.equal(first.day, '2026-12-01');
  assert.equal(first.counted, true);
  assert.equal(run.streak.state({ serverDay: '2026-12-01' }).todayBest, 10);
  const second = run.streak.finish({ total: 10, serverDay: '2026-12-02' });
  assert.equal(second.streak, 2);
  // The same server day twice counts once, whatever the device clock says.
  run.clock.day = '2026-12-09';
  assert.equal(run.streak.finish({ total: 10, serverDay: '2026-12-02' }).counted, false);
  // A server day after a gap: the streak starts again.
  assert.equal(run.streak.state({ serverDay: '2026-12-04' }).streak, 0);
  assert.equal(run.streak.finish({ total: 10, serverDay: '2026-12-04' }).streak, 1);
  // A serverDay that is not a day key is not used: the device clock decides.
  run.clock.day = '2026-12-05';
  for (const bad of ['yesterday', '2026-02-30', 20261205, null, '2026-12-05T08:00:00Z']) {
    assert.equal(run.streak.state({ serverDay: bad }).day, '2026-12-05');
  }
  assert.equal(run.streak.finish({ total: 10, serverDay: 'soon' }).streak, 2);
});

test('serverDay drops days that a fast device clock booked ahead of time', () => {
  const run = setup('2026-12-01');
  playDays(run, 2); // the 1st and the 2nd, for real
  run.clock.day = '2027-01-10'; // the device clock jumps ahead
  playDays(run, 2); // two days that have not happened
  assert.equal(run.stored().streak, 2);
  // Offline, the clock is right again: nothing counts while the store is ahead.
  run.clock.day = '2026-12-03';
  assert.equal(run.streak.finish({ total: 5 }).clockBack, true);
  // With the server's day: state() shows the truth and writes nothing.
  const before = run.saved.get(STREAK_KEY);
  const seen = run.streak.state({ serverDay: '2026-12-03' });
  assert.equal(seen.streak, 2);
  assert.equal(seen.todayBest, null);
  assert.equal(run.saved.get(STREAK_KEY), before);
  // finish() books the server's day on top of the two real days.
  const real = run.streak.finish({ total: 5, serverDay: '2026-12-03' });
  assert.equal(real.counted, true);
  assert.equal(real.clockBack, false);
  assert.equal(real.streak, 3);
  assert.deepEqual(Object.keys(run.stored().days), ['2026-12-01', '2026-12-02', '2026-12-03']);
  assert.equal(run.streak.state().streak, 3);
  // A server day before every stored day: the streak starts from that day.
  const ahead = setup('2027-06-01');
  playDays(ahead, 4);
  const start = ahead.streak.finish({ total: 5, serverDay: '2026-12-03' });
  assert.equal(start.streak, 1);
  assert.equal(start.longest, 4);
  assert.deepEqual(Object.keys(ahead.stored().days), ['2026-12-03']);
});

test('the store has a version, the history by day, the streak and the longest streak', () => {
  const run = setup('2026-12-01');
  run.streak.finish({ total: 2500, rank: 40 });
  run.clock.day = '2026-12-02';
  run.streak.finish({ total: 1800 });
  assert.deepEqual([...run.saved.keys()], [STREAK_KEY]);
  assert.deepEqual(run.stored(), {
    version: 1,
    streak: 2,
    longest: 2,
    days: { '2026-12-01': { total: 2500, best: 2500, rank: 40 }, '2026-12-02': { total: 1800, best: 1800 } },
    rewards: [],
  });
  // A reload reads the same state back.
  assert.deepEqual(run.open().state(), run.streak.state());
  assert.equal(run.open().state().streak, 2);
  // A total that is not a finite number counts as 0; a rank that is not a place is left out.
  run.clock.day = '2026-12-03';
  run.streak.finish({ total: NaN, rank: 0 });
  assert.deepEqual(run.stored().days['2026-12-03'], { total: 0, best: 0 });
  run.clock.day = '2026-12-04';
  assert.equal(run.streak.finish().streak, 4);
  assert.equal(run.streak.finish(null).streak, 4);
  assert.equal(run.streak.state(null).streak, 4);
  assert.deepEqual(run.stored().days['2026-12-04'], { total: 0, best: 0 });
  // A total can be below zero.
  run.clock.day = '2026-12-05';
  run.streak.finish({ total: -300 });
  run.streak.finish({ total: -900 });
  assert.deepEqual(run.stored().days['2026-12-05'], { total: -900, best: -300 });
});

test('a corrupt store resets safely and never throws', () => {
  const good = { version: 1, streak: 2, longest: 4, days: { '2026-11-29': { total: 5, best: 9 }, '2026-11-30': { total: 7, best: 7, rank: 3 } }, rewards: [3] };
  const corrupt = [
    'not json', '', '{', 'null', 'true', '42', '"text"', '[]', '{}',
    JSON.stringify({ ...good, version: 2 }),
    JSON.stringify({ ...good, version: '1' }),
    JSON.stringify({ ...good, streak: -1 }),
    JSON.stringify({ ...good, streak: 2.5 }),
    JSON.stringify({ ...good, streak: '2' }),
    JSON.stringify({ ...good, streak: 5 }), // longer than the longest
    JSON.stringify({ ...good, streak: 0 }), // played days with no streak
    JSON.stringify({ ...good, longest: null }),
    JSON.stringify({ ...good, days: {} }), // a streak with no played day
    JSON.stringify({ ...good, days: [] }),
    JSON.stringify({ ...good, days: null }),
    JSON.stringify({ ...good, days: { '2026-02-30': { total: 1, best: 1 } } }),
    JSON.stringify({ ...good, days: { yesterday: { total: 1, best: 1 } } }),
    JSON.stringify({ ...good, days: { '2026-11-30': null } }),
    JSON.stringify({ ...good, days: { '2026-11-30': { total: '7', best: 7 } } }),
    JSON.stringify({ ...good, days: { '2026-11-30': { total: 9, best: 7 } } }),
    JSON.stringify({ ...good, days: { '2026-11-30': { total: 7, best: 7, rank: 0 } } }),
    JSON.stringify({ ...good, rewards: 'all' }),
    JSON.stringify({ ...good, rewards: [3, 'seven'] }),
    '{"version":1,"streak":1,"longest":1,"days":{"__proto__":{"total":1,"best":1}},"rewards":[]}',
  ];
  for (const text of corrupt) {
    const run = setup('2026-12-01', new Map([[STREAK_KEY, text]]));
    const state = run.streak.state();
    assert.equal(state.streak, 0, text);
    assert.equal(state.longest, 0, text);
    assert.equal(state.todayBest, null, text);
    assert.ok(state.history.every((row) => !row.played), text);
    assert.equal(run.saved.get(STREAK_KEY), text, 'reading does not write');
    const first = run.streak.finish({ total: 50 });
    assert.equal(first.counted, true, text);
    assert.equal(first.streak, 1, text);
    assert.deepEqual(run.stored(), { version: 1, streak: 1, longest: 1, days: { '2026-12-01': { total: 50, best: 50 } }, rewards: [] });
  }
  // (the good store above does load: the check is not refusing everything)
  const run = setup('2026-12-01', new Map([[STREAK_KEY, JSON.stringify(good)]]));
  assert.equal(run.streak.state().streak, 2);
  assert.equal(run.streak.state().longest, 4);
  assert.equal(run.streak.finish({ total: 1 }).streak, 3);
});

test('a storage that is missing or throws keeps the streak in memory', () => {
  const day = { now: '2026-12-01' };
  const now = () => Date.parse(day.now + 'T20:00:00Z');
  const broken = {
    getItem() { throw new Error('storage is blocked'); },
    setItem() { throw new Error('storage is blocked'); },
  };
  const full = { getItem: () => null, setItem() { throw new Error('quota'); } };
  for (const storage of [null, undefined, broken, full, {}, 'storage']) {
    day.now = '2026-12-01';
    const streak = createStreak({ storage, now });
    assert.equal(streak.state().streak, 0);
    assert.equal(streak.finish({ total: 10 }).streak, 1);
    day.now = '2026-12-02';
    assert.equal(streak.finish({ total: 30 }).streak, 2);
    day.now = '2026-12-03';
    const third = streak.finish({ total: 20 });
    assert.equal(third.streak, 3);
    // (the reward is still given; its unlock comes back in the result)
    assert.equal(third.bonusCents, STREAK_REWARDS[0].bonusCents);
    assert.deepEqual(third.reward.unlock, { ...STREAK_REWARDS[0].unlock, source: 'streak' });
    assert.equal(streak.finish({ total: 5 }).bonusCents, 0);
    assert.equal(streak.state().todayBest, 20);
    // The streak breaks and reaches 3 again: with no unlock list to read, the store still knows the reward.
    for (const next of ['2026-12-10', '2026-12-11', '2026-12-12']) {
      day.now = next;
      const again = streak.finish({ total: 1 });
      assert.equal(again.bonusCents, 0);
      assert.equal(again.reward, null);
    }
    assert.equal(streak.state().streak, 3);
    streak.reset();
    assert.equal(streak.state().streak, 0);
  }
});

test('rewards at day 3, 7, 14 and 30, each once', () => {
  const run = setup('2026-12-01');
  const results = playDays(run, 31);
  const paid = results.map((result, i) => [i + 1, result.bonusCents]).filter(([, cents]) => cents > 0);
  assert.deepEqual(paid, STREAK_REWARDS.map((reward) => [reward.day, reward.bonusCents]));
  for (const reward of STREAK_REWARDS) {
    const result = results[reward.day - 1];
    assert.deepEqual(result.reward, { day: reward.day, bonusCents: reward.bonusCents, unlock: { ...reward.unlock, source: 'streak' } });
  }
  assert.ok(results.filter((result) => !result.bonusCents).every((result) => result.reward === null));
  assert.deepEqual(run.stored().rewards, [3, 7, 14, 30]);
  assert.deepEqual(run.unlocks(), {
    version: 1,
    unlocks: STREAK_REWARDS.map((reward) => ({ kind: reward.unlock.kind, id: reward.unlock.id, source: 'streak' })),
  });
  // A second finish on a reward day and a reload do not pay again.
  assert.equal(run.streak.finish({ total: 1 }).bonusCents, 0);
  assert.equal(run.open().finish({ total: 1 }).bonusCents, 0);
  // The streak breaks and comes back to 3 and 7: no second reward, no second unlock record.
  run.clock.day = addDays(run.clock.day, 5);
  const again = playDays(run, 8);
  assert.deepEqual(again.map((result) => result.streak), [1, 2, 3, 4, 5, 6, 7, 8]);
  assert.ok(again.every((result) => result.bonusCents === 0 && result.reward === null));
  assert.equal(run.unlocks().unlocks.length, 4);
  assert.equal(run.stored().longest, 31);
});

test('two open tabs on one storage pay a reward once', () => {
  const run = setup('2026-12-01');
  const other = run.open(); // a second tab, opened before any day was played
  playDays(run, 2);
  run.clock.day = '2026-12-03';
  assert.equal(other.state().streak, 2, 'the other tab sees the days of the first');
  assert.equal(run.streak.finish({ total: 10 }).bonusCents, STREAK_REWARDS[0].bonusCents);
  const late = other.finish({ total: 20 });
  assert.equal(late.counted, false);
  assert.equal(late.bonusCents, 0);
  assert.equal(late.streak, 3);
  assert.equal(run.streak.state().todayBest, 20);
  assert.equal(run.unlocks().unlocks.length, 1);
});

test('the unlock list is append-only and keeps the records that other code wrote', () => {
  const theirs = [
    { kind: 'car', id: 'riptide-spider', source: 'shop', paidCents: 250000 },
    'a record in a shape this module does not know',
    { kind: 'badge', id: 'streak-3', source: 'event' }, // the same unlock from another source is not the streak's
  ];
  const saved = new Map([[UNLOCKS_KEY, JSON.stringify({ version: 1, unlocks: theirs, updated: 'by the shop' })]]);
  const run = setup('2026-12-01', saved);
  const results = playDays(run, 3);
  assert.equal(results[2].bonusCents, STREAK_REWARDS[0].bonusCents);
  const ours3 = { kind: 'badge', id: 'streak-3', source: 'streak' };
  assert.deepEqual(run.unlocks(), { version: 1, unlocks: [...theirs, ours3], updated: 'by the shop' });
  // Other code appends a record of its own; the next reward goes after it.
  const later = { kind: 'paint', id: 'fog-grey', source: 'race' };
  saved.set(UNLOCKS_KEY, JSON.stringify({ ...run.unlocks(), unlocks: [...run.unlocks().unlocks, later] }));
  run.clock.day = addDays(run.clock.day, 1);
  const more = playDays(run, 4);
  assert.equal(more[3].streak, 7);
  assert.equal(more[3].bonusCents, STREAK_REWARDS[1].bonusCents);
  const ours7 = { kind: 'badge', id: 'streak-7', source: 'streak' };
  assert.deepEqual(run.unlocks(), { version: 1, unlocks: [...theirs, ours3, later, ours7], updated: 'by the shop' });
  // Days with no reward leave the list as it is, to the letter.
  const text = saved.get(UNLOCKS_KEY);
  run.clock.day = addDays(run.clock.day, 1);
  playDays(run, 3);
  assert.equal(saved.get(UNLOCKS_KEY), text);
});

test('reset() empties the streak store and leaves the unlock list alone', () => {
  const run = setup('2026-12-01');
  playDays(run, 3);
  const list = run.saved.get(UNLOCKS_KEY);
  assert.equal(JSON.parse(list).unlocks.length, 1);
  run.streak.reset();
  assert.deepEqual(run.stored(), { version: 1, streak: 0, longest: 0, days: {}, rewards: [] });
  assert.equal(run.saved.get(UNLOCKS_KEY), list);
  const state = run.streak.state();
  assert.equal(state.streak, 0);
  assert.equal(state.longest, 0);
  assert.ok(state.history.every((row) => !row.played));
  // The unlock is the lasting record of the reward: day 3 after a reset pays nothing and appends nothing.
  run.clock.day = '2026-12-10';
  const again = playDays(run, 3);
  assert.deepEqual(again.map((result) => result.streak), [1, 2, 3]);
  assert.ok(again.every((result) => result.bonusCents === 0 && result.reward === null));
  assert.equal(run.saved.get(UNLOCKS_KEY), list);
});

test('a corrupt unlock list starts again; a newer list is left alone; a lost record is appended again', () => {
  for (const text of ['not json', '[]', 'null', '{"version":1}', '{"version":1,"unlocks":{}}', '{"unlocks":[]}']) {
    const run = setup('2026-12-01', new Map([[UNLOCKS_KEY, text]]));
    const results = playDays(run, 3);
    assert.equal(results[2].bonusCents, STREAK_REWARDS[0].bonusCents, text);
    assert.deepEqual(run.unlocks(), { version: 1, unlocks: [{ kind: 'badge', id: 'streak-3', source: 'streak' }] });
  }
  // A list with a higher version comes from a newer build: it is not rewritten.
  const newer = JSON.stringify({ version: 2, items: { car: ['riptide-spider'] } });
  const run = setup('2026-12-01', new Map([[UNLOCKS_KEY, newer]]));
  const results = playDays(run, 3);
  assert.equal(results[2].bonusCents, STREAK_REWARDS[0].bonusCents);
  assert.deepEqual(results[2].reward.unlock, { kind: 'badge', id: 'streak-3', source: 'streak' });
  assert.equal(run.saved.get(UNLOCKS_KEY), newer);
  // (the streak store alone remembers the reward here: day 3 a second time pays nothing)
  run.clock.day = '2026-12-10';
  const again = playDays(run, 3);
  assert.equal(again[2].streak, 3);
  assert.ok(again.every((result) => result.bonusCents === 0 && result.reward === null));
  assert.deepEqual(run.stored().rewards, [3]);
  assert.equal(run.saved.get(UNLOCKS_KEY), newer);
  // The list is lost after the reward was given: the next day that counts appends the record again.
  const lost = setup('2026-12-01');
  playDays(lost, 3);
  lost.saved.delete(UNLOCKS_KEY);
  lost.clock.day = '2026-12-04';
  assert.equal(lost.streak.finish({ total: 1 }).bonusCents, 0);
  assert.deepEqual(lost.unlocks(), { version: 1, unlocks: [{ kind: 'badge', id: 'streak-3', source: 'streak' }] });
});

test('state() shows the last 30 days and the store keeps the newest 400 played days', () => {
  const run = setup('2026-01-01');
  playDays(run, 20, 100);
  run.clock.day = addDays(run.clock.day, 3); // two days missed
  playDays(run, 430, 200);
  const state = run.streak.state();
  assert.equal(state.streak, 430);
  assert.equal(state.longest, 430);
  assert.equal(state.history.length, 30);
  assert.equal(state.history.at(-1).day, run.clock.day);
  assert.equal(state.history[0].day, addDays(run.clock.day, -29));
  assert.ok(state.history.every((row) => row.played && row.best === 200));
  const days = Object.keys(run.stored().days);
  assert.equal(days.length, 400);
  assert.equal(days.at(-1), run.clock.day);
  assert.equal(days[0], addDays(run.clock.day, -399));
  assert.deepEqual(days, [...days].sort());
  // The trimmed store loads again and goes on.
  run.clock.day = addDays(run.clock.day, 1);
  assert.equal(run.open().finish({ total: 1 }).streak, 431);
});
