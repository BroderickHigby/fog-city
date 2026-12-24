import test from 'node:test';
import assert from 'node:assert/strict';
import { VIEW, levels } from './rivals-levels.mjs';

test('only the nearest cars get the full model', () => {
  assert.deepEqual(levels([5, 4, 6, 30, 100, null, 500]), ['near', 'near', 'mid', 'mid', 'far', null, null]);
  assert.equal(levels([VIEW.near + 1])[0], 'mid');
});
