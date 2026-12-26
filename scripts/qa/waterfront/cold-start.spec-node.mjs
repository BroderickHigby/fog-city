import test from 'node:test';
import assert from 'node:assert/strict';
import { heldBy, percentile, stallsBetween } from './cold-start.mjs';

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

test('a profile window names the functions on the stack, callers first', () => {
  const frame = (functionName) => ({ functionName, url: 'http://x/assets/game-abc.js', lineNumber: 1 });
  const profile = {
    startTime: 0,
    nodes: [{ id: 1, callFrame: frame('(root)'), children: [2, 4] }, { id: 2, callFrame: frame('build'), children: [3] },
      { id: 3, callFrame: frame('mesh') }, { id: 4, callFrame: frame('(idle)') }],
    samples: [3, 3, 2, 4, 3],
    timeDeltas: [1000, 1000, 1000, 1000, 1000],
  };
  assert.deepEqual(heldBy(profile, 0, 4500), { busy: 3, top: [[3, 'build'], [2, 'mesh']] });
  // (a window that cuts two samples: half of the 'mesh' sample and half of the 'build' one, each rounded to the ms)
  assert.deepEqual(heldBy(profile, 2500, 3500), { busy: 1, top: [[1, 'build'], [1, 'mesh']] });
  // (a sample longer than the window counts only for the window)
  assert.equal(heldBy({ ...profile, samples: [3, 3], timeDeltas: [1000, 10000] }, 0, 2000).busy, 1);
});
