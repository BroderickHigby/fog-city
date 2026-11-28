import test from 'node:test';
import assert from 'node:assert/strict';
import { keyboardSteering } from './keyboard-steering.mjs';

test('short presses allow a smaller correction at speed, while a held key reaches either lock', () => {
  const slow = keyboardSteering(0, 1, 0, .1);
  const fast = keyboardSteering(0, 1, 28, .1);
  assert(fast > 0 && fast < slow && slow < 1);
  assert.equal(keyboardSteering(0, -1, 28, 1), -1);
  assert.equal(keyboardSteering(1, 0, 28, .18), 0);
});

test('countersteering crosses the centre once and gives the same result at different tick sizes', () => {
  let value = .65;
  for (let i = 0; i < 12; i++) value = keyboardSteering(value, -1, 12, 1 / 60);
  assert(value < -.5 && value > -.75);
  assert(Math.abs(value - keyboardSteering(.65, -1, 12, .2)) < 1e-10);
});
