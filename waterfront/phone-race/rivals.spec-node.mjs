import test from 'node:test';
import assert from 'node:assert/strict';
import { VIEW, inTheWay, levels, tallBoom } from './rivals-levels.mjs';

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

test('on a phone held upright no car stands between the camera and the player', () => {
  const upright = tallBoom(402 / 874) * 1.15; // (the camera stands 2.7 m farther back, a car on the player's bumper is 4.4 m before it)
  assert.deepEqual([inTheWay(4.4, .5), inTheWay(4.4, .5, false, upright)], [false, true]);
  assert.equal(inTheWay(8.9, 0, false, upright), false); // (as far as the player's car is)
  assert.equal(inTheWay(4.4, 2.1, false, upright), false); // (in the next lane)
  assert.equal(tallBoom(874 / 402), 0);
});
