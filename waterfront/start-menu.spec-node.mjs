import test from 'node:test';
import assert from 'node:assert/strict';
import { sanFranciscoTimePreset } from './art/presets.js';

test('automatic scene starts follow San Francisco local time through daylight saving changes', () => {
  for (const [utc, expected] of [
    ['2026-01-02T07:30Z','night'], ['2026-01-02T15:00Z','morning'],
    ['2026-07-02T13:00Z','morning'], ['2026-07-02T20:30Z','clear'],
    ['2026-07-03T02:00Z','blue-hour'], ['2026-07-03T03:00Z','night'],
  ]) assert.equal(sanFranciscoTimePreset(new Date(utc)), expected);
});
