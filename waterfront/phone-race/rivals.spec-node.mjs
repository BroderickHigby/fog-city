import test from 'node:test';
import assert from 'node:assert/strict';
import { VIEW, inTheWay, levels } from './rivals-levels.mjs';

test('only the nearest cars get the full model', () => {
  assert.deepEqual(levels([5, 4, 6, 30, 100, null, 500]), ['near', 'near', 'mid', 'mid', 'far', null, null]);
  assert.equal(levels([VIEW.near + 1])[0], 'mid');
});

test('a car under the camera is not drawn, a car beside or before the player is', () => {
  assert.equal(inTheWay(0, .5), true); // (right behind the player's bumper)
  assert.equal(inTheWay(1, -2.1), false); // (it overtakes on the left)
  assert.equal(inTheWay(9, 0), false); // (before the player)
  assert.equal(inTheWay(-8, 0), false); // (far behind: nobody sees it)
  assert.deepEqual([inTheWay(1, 2), inTheWay(1, 2, true)], [false, true]); // (no flicker at the edge)
});
