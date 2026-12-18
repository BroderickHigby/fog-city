// LC_ALL=C node --test waterfront/daily/streak.spec-node.mjs
// S3, the streak: consecutive days, a missed day, two finishes on one day, the clock moved back,
// a corrupt store, the rewards and the unlock list.
import assert from 'node:assert/strict';
import test from 'node:test';
import { freshDaily, parseDaily, recordFinish, streakOn, historyRow, appendUnlock, nextAttempt, mergeServerHistory, REWARDS } from './streak.mjs';
import { addDays } from './daily.mjs';

const play = (d, day, total = 5000) => recordFinish(d, day, total).daily;

test('consecutive days raise the streak', () => {
  let d = freshDaily();
  for (let i = 0; i < 4; i++) d = play(d, addDays('2026-11-27', i));
  assert.equal(d.streak, 4);
  assert.equal(streakOn(d, '2026-11-30'), 4);
  assert.equal(streakOn(d, '2026-12-01'), 4, 'still alive the next day before the shift');
  assert.equal(d.longest, 4);
});

test('a missed day sets the streak to 0, and the next finish starts at 1', () => {
  let d = play(play(freshDaily(), '2026-11-27'), '2026-11-28');
  assert.equal(streakOn(d, '2026-11-30'), 0);
  d = play(d, '2026-11-30');
  assert.equal(d.streak, 1);
  assert.equal(d.longest, 2);
});

test('two finishes on one day count once; the best of the day counts', () => {
  let d = freshDaily();
  let r = recordFinish(d, '2026-11-30', 4000); d = r.daily;
  assert.equal(r.counted, true);
  r = recordFinish(d, '2026-11-30', 9000); d = r.daily;
  assert.equal(r.counted, false);
  assert.equal(r.isBest, true);
  r = recordFinish(d, '2026-11-30', 6000); d = r.daily;
  assert.equal(r.isBest, false);
  assert.equal(d.streak, 1);
  assert.equal(d.days['2026-11-30'].best, 9000);
  assert.equal(d.days['2026-11-30'].finishes, 3);
});

test('a clock moved back adds no day', () => {
  let d = play(play(freshDaily(), '2026-11-29'), '2026-11-30');
  const r = recordFinish(d, '2026-11-25', 7000);
  assert.equal(r.counted, false);
  assert.equal(r.daily.streak, 2);
  assert.equal(r.daily.days['2026-11-25'], undefined);
  assert.equal(r.daily.days['2026-11-30'].best, 7000, 'it counts on the last day');
});

test('a corrupt store resets safely', () => {
  for (const text of ['{', 'null', '[]', '42', '{"version":2}', '{"version":1,"days":[1]}', undefined]) assert.deepEqual(parseDaily(text), freshDaily(), String(text));
  const mixed = parseDaily(JSON.stringify({ version: 1, days: { '2026-11-30': { best: 500 }, 'bad': { best: 1 }, '2026-11-29': { best: 'x' } }, lastDay: '2026-11-30', streak: -3 }));
  assert.deepEqual(Object.keys(mixed.days), ['2026-11-30']);
  assert.equal(mixed.streak, 0);
  const round = play(freshDaily(), '2026-11-30');
  assert.deepEqual(parseDaily(JSON.stringify(round)), round);
});

test('rewards at day 3, 7, 14 and 30, each once per streak, with an unlock record', () => {
  let d = freshDaily(), got = [];
  for (let i = 0; i < 30; i++) { const r = recordFinish(d, addDays('2026-11-01', i), 100); d = r.daily; got.push(...r.rewards.map((x) => x.days)); }
  assert.deepEqual(got, [3, 7, 14, 30]);
  assert.deepEqual(recordFinish(d, '2026-11-30', 999).rewards, [], 'a second finish on day 30 pays nothing more');
  assert.deepEqual(REWARDS.map((r) => r.days), [3, 7, 14, 30]);
  let text = null;
  for (const r of REWARDS) text = JSON.stringify(appendUnlock(text, { ...r.unlock, source: 'streak' }));
  const list = JSON.parse(text);
  assert.equal(list.version, 1);
  assert.equal(list.unlocks.length, 4);
  assert.ok(list.unlocks.every((u) => u.source === 'streak' && u.kind && u.id));
  assert.equal(appendUnlock(text, { ...REWARDS[0].unlock, source: 'streak' }).unlocks.length, 4, 'no duplicate');
  assert.equal(appendUnlock('garbage', { kind: 'paint', id: 'x', source: 'streak' }).unlocks.length, 1);
});

test('the history row, attempts and the board\'s history', () => {
  let d = play(play(freshDaily(), '2026-11-28', 300), '2026-11-30', 800);
  const row = historyRow(d, '2026-11-30', 30);
  assert.equal(row.length, 30);
  assert.deepEqual(row.slice(-3).map((r) => r.played), [true, false, true]);
  assert.equal(row.at(-1).best, 800);
  const a = nextAttempt(d, '2026-11-30');
  assert.equal(a.attempt, 1);
  assert.equal(nextAttempt(a.daily, '2026-11-30').attempt, 2);
  d = mergeServerHistory(d, [{ day: '2026-11-29', best: 400, rank: 3 }, { day: '2026-11-30', best: 700, rank: 1 }]);
  assert.equal(d.days['2026-11-29'].best, 400);
  assert.equal(d.days['2026-11-30'].best, 800);
  assert.equal(d.days['2026-11-30'].rank, 1);
});
