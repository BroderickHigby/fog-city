import test from 'node:test';
import assert from 'node:assert/strict';
import { flow, scenarios, STARTS } from './openings.mjs';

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
