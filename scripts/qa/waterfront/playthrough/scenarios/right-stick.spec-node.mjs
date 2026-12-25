import test from 'node:test';
import assert from 'node:assert/strict';
import { turn, verdict } from './right-stick.mjs';

const went = (right, up = 0) => ({ right, up });

test('a turn is the short way round, and to the right it is positive', () => {
  assert.equal(turn(10, 350), 20);
  assert.equal(turn(350, 10), -20);
  assert.equal(turn(90, 90), 0);
});

test('four pushes say in words which way each one looks', () => {
  assert.deepEqual(verdict({ right: went(58), left: went(-57), up: went(0, 6), down: went(0, -9) }), { side: 'right looks right', height: 'down looks down', wrong: null });
  assert.deepEqual(verdict({ right: went(-58), left: went(57), up: went(0, -6), down: went(0, 9) }), { side: 'right looks left', height: 'down looks up', wrong: null });
});

test('a stick that does nothing, or two things at once, is wrong', () => {
  assert.match(verdict({ right: went(3), left: went(-57), up: went(0, 6), down: went(0, -9) }).wrong, /to the right turned the view 3 degrees/);
  assert.match(verdict({ right: went(58), left: went(57), up: went(0, 6), down: went(0, -9) }).wrong, /to the left 57/);
  assert.match(verdict({ right: went(58), left: went(-57), up: went(0, 1), down: went(0, 0) }).wrong, /lifted the view 1 degrees/);
  assert.match(verdict({ right: went(58), left: went(-57), up: went(20, 6), down: went(0, -9) }).wrong, /20 degrees to the side/);
});
