import test from 'node:test';
import assert from 'node:assert/strict';

test('shader program report: links, distinct source pairs, used programs and spot counts up to a moment', async () => {
  const { summarize } = await import('./shader-programs.mjs');
  const programs = [
    { at: 10, pair: 'a:b:', usedAt: 20, spots: 8 }, { at: 12, pair: 'c:d:', usedAt: null, spots: 8 },
    { at: 15, pair: 'e:f:', usedAt: 90, spots: null }, { at: 80, pair: 'a:b:', usedAt: 85, spots: 10 },
  ];
  assert.deepEqual(summarize(programs, 50), { links: 3, pairs: 3, used: 1, spots: { 8: 2 } });
  assert.deepEqual(summarize(programs), { links: 4, pairs: 3, used: 3, spots: { 8: 2, 10: 1 } });
});
