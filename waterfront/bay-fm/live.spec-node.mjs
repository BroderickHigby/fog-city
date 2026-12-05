import test from 'node:test';
import assert from 'node:assert/strict';
import { joinInProgress } from './live.mjs';

test('the song played on while the radio was off', () => {
  assert.deepEqual(joinInProgress(40, 200, 25), { at: 65 });
});

test('a song that ended while the radio was off gives way to the next one', () => {
  assert.deepEqual(joinInProgress(150, 200, 60), { next: true });
  assert.deepEqual(joinInProgress(150, 200, 48), { next: true });
});

test('no time away, or a song of unknown length, picks up where it was', () => {
  assert.deepEqual(joinInProgress(40, 200, 0), { at: 40 });
  assert.deepEqual(joinInProgress(40, NaN, 30), { at: 40 });
  assert.deepEqual(joinInProgress(40, 200, -5), { at: 40 });
});
