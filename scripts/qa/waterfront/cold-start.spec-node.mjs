import test from 'node:test';
import assert from 'node:assert/strict';
import { percentile, stallsBetween } from './cold-start.mjs';

test('the 95th percentile of a few runs is the slowest run', () => {
  assert.equal(percentile([300, 100, 200], 0.95), 300);
  assert.equal(percentile([300, 100, 200], 0.5), 200);
  assert.equal(percentile(Array.from({ length: 20 }, (_, i) => i + 1), 0.95), 19);
  assert.equal(percentile([null, undefined, 5], 0.95), 5);
  assert.equal(percentile([], 0.5), null);
});

test('stalls are counted between the first playable frame and the settled city', () => {
  const stalls = [[900, 400], [2000, 300], [3000, 1200], [9000, 500]];
  assert.deepEqual(stallsBetween(stalls, 1000, 5000), { count: 2, total: 1500, longest: 1200 });
  assert.deepEqual(stallsBetween(stalls, 1000), { count: 3, total: 2000, longest: 1200 });
  assert.deepEqual(stallsBetween([], 0), { count: 0, total: 0, longest: 0 });
});
