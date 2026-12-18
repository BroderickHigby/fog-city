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

test('high-speed taps are gentler without delaying full lock or countersteering', () => {
  const speed = 28;
  const dt = 1 / 60;
  const rate = 6.3 - 1.45;
  assert(keyboardSteering(0, 1, speed, dt) < .75 * rate * dt);
  assert.equal(keyboardSteering(0, 1, speed, 1 / rate), 1);
  assert.equal(keyboardSteering(.9, -1, speed, .1), .9 - 8 * .1);
  for (const hz of [30, 60, 120]) {
    let v = .5;
    for (let i = 0; i < hz / 5; i++) v = keyboardSteering(v, -1, speed, 1 / hz);
    assert(Math.abs(v - keyboardSteering(.5, -1, speed, .2)) < 1e-10);
  }
});
