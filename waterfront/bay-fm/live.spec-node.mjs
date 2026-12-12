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

test('an opening stream rejoins only inside downloaded audio while its length is unknown', () => {
  const buffered = { length: 2, start: i => [0, 10][i], end: i => [4, 14][i] };
  assert.deepEqual(joinInProgress(.66, Infinity, .9, buffered), { at: 1.56 });
  assert.deepEqual(joinInProgress(1, Infinity, 9, buffered), { at: 10 });
  assert.deepEqual(joinInProgress(1, Infinity, 3, buffered), { at: 1 });
  assert.deepEqual(joinInProgress(1, Infinity, 20, buffered), { at: 1 });
});

test('no time away, or unknown length without buffered audio, picks up where it was', () => {
  assert.deepEqual(joinInProgress(40, 200, 0), { at: 40 });
  assert.deepEqual(joinInProgress(40, NaN, 30), { at: 40 });
  assert.deepEqual(joinInProgress(40, 200, -5), { at: 40 });
});
