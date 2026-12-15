import assert from 'node:assert/strict';
import test from 'node:test';
import { RANKS, MAX_RANK, rankOf, titleOf, standing, rewardCents, rewardBetween } from './ranks.mjs';
import { XP, award, freshSeen } from './xp.mjs';

// What the game has of each thing that can be done only once (COMMON.md; counted from the game's data).
const CITY = { challenges: 43, postcards: 40, relics: 50, blocks: 15_671, names: 2_438, districts: 41 };

test('thirty ranks, each further than the last, each with a title and a line of its own', () => {
  assert.equal(MAX_RANK, 30);
  assert.equal(RANKS[0].xp, 0);
  for (let i = 1; i < RANKS.length; i++) assert.ok(RANKS[i].xp > RANKS[i - 1].xp, 'rank ' + (i + 1) + ' is further than rank ' + i);
  // (the step to the next rank never gets shorter: a rank is never easier than the one before it)
  for (let i = 2; i < RANKS.length; i++) assert.ok(RANKS[i].xp - RANKS[i - 1].xp >= RANKS[i - 1].xp - RANKS[i - 2].xp, 'the step to rank ' + (i + 1));
  assert.equal(new Set(RANKS.map((r) => r.title)).size, 30);
  assert.equal(new Set(RANKS.map((r) => r.line)).size, 30);
  for (const r of RANKS) {
    assert.ok(r.title.length >= 4 && r.title.length <= 20, r.title + ' fits the HUD chip');
    assert.ok(r.line.length >= 10 && r.line.length <= 64, r.title + ' has a short line');
  }
});

test('rankOf: the rank a total has reached, for any number it is handed', () => {
  assert.equal(rankOf(0), 1);
  assert.equal(rankOf(59), 1);
  assert.equal(rankOf(60), 2);
  assert.equal(rankOf(249.9), 2);
  assert.equal(rankOf(250), 3);
  assert.equal(rankOf(399_999), 29);
  assert.equal(rankOf(400_000), 30);
  assert.equal(rankOf(1e12), 30);
  for (const bad of [-5, NaN, undefined, null, 'x', Infinity]) assert.equal(rankOf(bad), 1);
  for (let n = 1; n <= MAX_RANK; n++) assert.equal(rankOf(RANKS[n - 1].xp), n);
});

test('the first rank comes with the first fare or the opening race', () => {
  const shortest = award(freshSeen(), 'fare', { mode: 'drive', metres: 0, cents: 1250 });
  assert.equal(rankOf(shortest.xp), 2, 'any fare a player drives');
  const lost = award(freshSeen(), 'race', { won: false, how: 'line', position: 8, field: 8, opening: true });
  assert.equal(rankOf(lost.xp), 2, 'the opening race, lost');
  const won = award(freshSeen(), 'race', { won: true, how: 'line', position: 1, field: 8, opening: true });
  assert.equal(rankOf(won.xp), 3, 'the opening race, won');
});

test('everything that can be done only once carries a driver to about rank 25', () => {
  const medals = CITY.challenges * (XP.runBest + XP.medals[1] + XP.medals[2] + XP.medals[3]);
  const streets = (CITY.blocks - CITY.names) * XP.block + CITY.names * XP.street;
  const districts = CITY.districts * (3 * XP.district + XP.districtDone);
  const once = medals + CITY.postcards * XP.postcard + CITY.relics * XP.relic + streets + districts;
  assert.equal(once, 203_428);
  assert.equal(rankOf(once), 25);
  // (and the last five ranks are still ahead: they are for fares, races, gigs and flow)
  assert.ok(RANKS[MAX_RANK - 1].xp >= once * 1.9);
});

test('standing: the rank, the way to the next one and what it pays', () => {
  const start = standing(0);
  assert.deepEqual({ rank: start.rank, title: start.title, floor: start.floor, progress: start.progress }, { rank: 1, title: 'Day-One Rookie', floor: 0, progress: 0 });
  assert.deepEqual(start.next, { rank: 2, title: 'Meter Runner', xp: 60, need: 60, cents: 10_000 });
  const mid = standing(425); // (half way from 250 to 600)
  assert.equal(mid.rank, 3);
  assert.equal(mid.progress, 0.5);
  assert.equal(mid.next.need, 175);
  assert.equal(mid.next.title, 'Hill Starter');
  const top = standing(987_654);
  assert.equal(top.rank, 30);
  assert.equal(top.title, 'Legend of the Fog');
  assert.equal(top.progress, 1);
  assert.equal(top.next, null);
  assert.equal(standing(-3).xp, 0);
  assert.equal(standing(99.9).xp, 99, 'whole XP only');
  assert.ok(start.line.length > 0 && top.line.length > 0);
});

test('titleOf: a title for any rank number', () => {
  assert.equal(titleOf(1), 'Day-One Rookie');
  assert.equal(titleOf(30), 'Legend of the Fog');
  assert.equal(titleOf(0), 'Day-One Rookie');
  assert.equal(titleOf(99), 'Legend of the Fog');
  assert.equal(titleOf(NaN), 'Day-One Rookie');
});

test('a new rank pays $100 rising to $500, once, and several ranks at once pay their sum', () => {
  assert.equal(rewardCents(1), 0, 'nothing for the rank a driver starts with');
  assert.equal(rewardCents(2), 10_000);
  assert.equal(rewardCents(30), 50_000);
  assert.equal(rewardCents(31), 0);
  assert.equal(rewardCents(NaN), 0);
  for (let n = 3; n <= MAX_RANK; n++) assert.ok(rewardCents(n) >= rewardCents(n - 1), 'rank ' + n + ' pays no less than the one before');
  assert.equal(rewardBetween(1, 2), 10_000);
  assert.equal(rewardBetween(1, 9), 4 * 10_000 + 4 * 15_000);
  assert.equal(rewardBetween(9, 9), 0);
  assert.equal(rewardBetween(12, 3), 0);
  // (every rank together: less than the whole shop, about $10,000)
  assert.equal(rewardBetween(1, MAX_RANK), 815_000);
  assert.equal(rewardBetween(0, 99), 815_000);
});
