// LC_ALL=C node --test waterfront/race/ladder.spec-node.mjs
// The race ladder (ladder.mjs; Broderick, 2026-12-15: "make the races progressively harder and you only get
// 500 for second and then you lose money in fourth place or more"): the levels, what each place pays, how
// the line settles it, and that a higher level is a harder race for the race test driver.
import assert from 'node:assert/strict';
import test from 'node:test';
import { PRIZE, FORFEIT_CENTS, prizeFor, prizeLine, prizeResult, ladderOf } from './ladder.mjs';
import { COURSES } from './courses.mjs';
import { settleFinish } from './settle.mjs';
import { STAKE_CENTS } from './state.mjs';
import { runTable, balance } from './field-table.mjs';

const ladder = ladderOf(COURSES);

test('every race but Race Dax and the opening run has a level, 1 to 12 with none missing or shared', () => {
  assert.deepEqual(ladder.map((c) => c.level), Array.from({ length: ladder.length }, (_, i) => i + 1));
  assert.equal(ladder.length, 12);
  for (const c of COURSES) assert.equal(Boolean(c.level), !c.north && !c.opening, c.id);
  // (the iconic courses of 2026-12-15 are on it)
  for (const id of ['golden-gate', 'castro', 'coit', 'lombard', 'california', 'market']) assert.ok(ladder.some((c) => c.id === id), id);
  // (each course's own pace for the field: the balance table set it, in the band the rival drivers stay sane in)
  for (const c of ladder) assert.ok(c.pace >= 0.85 && c.pace <= 1.2, c.id + ' pace ' + c.pace);
});

test('second pays $500, third $200, fourth or worse costs the player; first pays more the higher the level', () => {
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7, 8].map((p) => prizeFor(p, 1)), [100000, 50000, 20000, -25000, -50000, -75000, -100000, -100000]);
  for (let level = 1; level <= ladder.length; level++) {
    assert.equal(prizeFor(2, level), 50000);
    for (let p = 4; p <= 8; p++) assert.ok(prizeFor(p, level) < 0, `level ${level} place ${p}`);
    if (level > 1) assert.ok(prizeFor(1, level) > prizeFor(1, level - 1));
  }
  assert.equal(prizeFor(1, 12), 375000, 'the shop says first pays $1,000 to $3,750 (progress/shop-view.js)');
  // (losing never pays, and finishing further back never costs less)
  for (let p = 2; p <= 8; p++) assert.ok(prizeFor(p, 5) <= prizeFor(p - 1, 5));
  // (leaving costs what last place does, and what the forfeit record books)
  assert.equal(FORFEIT_CENTS, -prizeFor(8, 3));
  assert.equal(FORFEIT_CENTS, STAKE_CENTS);
  assert.equal(prizeFor(1, 0), 0, 'no level, no ladder money');
  assert.equal(prizeLine(4), 'Level 4 · 1st $1,750 · 2nd $500 · 3rd $200 · 4th or worse you pay');
  assert.equal(prizeResult(50000), 'You win $500.');
  assert.equal(prizeResult(-75000), 'You pay $750.');
  void PRIZE;
});

test('the line settles a ladder race by place alone: no Dax stake, no purse; a forfeit costs last place', () => {
  const id = 'race:s1:7:leg1';
  const field = (at) => { const o = ['race:dax', 'race:b', 'race:c', 'race:d', 'race:e', 'race:f', 'race:g']; o.splice(at - 1, 0, 'player'); return o; };
  for (const [place, cents] of [[1, 150000], [2, 50000], [3, 20000], [4, -25000], [8, -100000]]) {
    // (the race state's own stake, Dax first or the player first, plays no part)
    const s = settleFinish({ event: { how: 'line', winner: place === 1 ? 'player' : 'race:dax', deltaCents: place === 1 ? 100000 : -100000 }, order: field(place), moneyId: id, level: 3 });
    assert.equal(s.position, place);
    assert.deepEqual(s.stake, { id, cents }, 'place ' + place);
    assert.equal(s.prizeCents, cents);
    assert.equal(s.purse, null);
    assert.equal(s.won, place === 1);
  }
  const left = settleFinish({ event: { how: 'forfeit', winner: 'race:dax', deltaCents: -100000 }, order: field(1), moneyId: id, level: 7 });
  assert.deepEqual(left.stake, { id, cents: -FORFEIT_CENTS });
  assert.equal(left.won, false);
  // (a rematch on a ladder course still moves no money; the north course keeps the Dax wager and the purse)
  const rematch = settleFinish({ event: { how: 'line', winner: 'player', deltaCents: 0 }, order: ['player', 'race:dax'], rematch: { rival: 'dax' }, moneyId: id, level: 5 });
  assert.equal(rematch.stake, null);
  assert.equal(rematch.purse, null);
  const north = settleFinish({ event: { how: 'line', winner: 'race:dax', deltaCents: -100000 }, order: field(2), moneyId: id });
  assert.deepEqual(north.stake, { id, cents: -100000 });
  assert.equal(north.purseCents, 25000);
});

test('a higher level is a harder race: the race test driver finishes further back on the top level than on the first', { timeout: 600000 }, async () => {
  const first = ladder[0].id, top = ladder.at(-1).id;
  const a = balance(await runTable({ count: 10, course: first, workers: 4 }));
  const b = balance(await runTable({ count: 10, course: top, workers: 4 }));
  assert.ok(b.mean >= a.mean + 1.5, `level 1 (${first}) mean place ${a.mean}, ${a.wins} wins; level ${ladder.length} (${top}) mean place ${b.mean}, ${b.wins} wins`);
  assert.ok(a.wins >= 2, `level 1 is winnable: ${a.wins} wins in 10`);
});
