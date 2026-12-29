import test from 'node:test';
import assert from 'node:assert/strict';
import { awayM, flow, hurry, scenarios, STARTS } from './openings.mjs';

const MPH = 1 / 2.23694;
const drive = (speeds) => speeds.map((mph, n) => [n, mph * MPH]);

test('the first minute: the share over 40 mph, and the longest time held under 25 mph', () => {
  assert.deepEqual(flow(drive([0, 20, 30, 45, 50, 50, 50, 50, 50, 50, 50])), { over40: '80 percent of the first minute', longestUnder25: 0 });
  // (the standing start does not count as held)
  assert.equal(flow(drive([0, 5, 10, 20, 30, 45])).longestUnder25, 0);
  // (held twice: the longer time counts)
  assert.equal(flow(drive([0, 30, 20, 20, 30, 20, 20, 20, 20, 45])).longestUnder25, 4);
  assert.deepEqual(flow([]), { over40: null, longestUnder25: 0 });
});

test('each start that the page may draw has its race, and a game without the list has no such plays', () => {
  assert.deepEqual(scenarios.map((s) => s.id), STARTS.length ? ['openings-first-look', ...STARTS.map((id) => 'opening-from-' + id)] : []);
});

test('how far a car is after twelve seconds: less for a first-time player, never less than that for the others', () => {
  assert.deepEqual(['novice', 'average', 'expert', undefined].map(awayM), [96, 120, 120, 120]);
});

test('after the line one start begins another race, others call a rider, and at least a third let the getaway begin', () => {
  const how = STARTS.map((id) => hurry(id)), count = (what) => how.filter((h) => h === what).length;
  if (!STARTS.length) return;
  assert.equal(count('race'), 1);
  assert.ok(count('rider') >= 3 && count(null) >= STARTS.length / 3, JSON.stringify(how));
  // (a list without Market Street has no such start, and the others keep their turns)
  assert.deepEqual(['a', 'b', 'c'].map((id) => hurry(id, ['a', 'b', 'c'])), [null, 'rider', null]);
});
