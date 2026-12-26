// What the HUD writes: node --test waterfront/phone-race/hud.spec-node.mjs
import assert from 'node:assert/strict';
import test from 'node:test';
import { clock, ordinal } from './hud.js';

test('a time has no sixty seconds, and a place its letters', () => {
  assert.deepEqual([0, 59.94, 59.96, 119.96, 127.42, 600].map(clock), ['0:00.0', '0:59.9', '1:00.0', '2:00.0', '2:07.4', '10:00.0']);
  assert.deepEqual([1, 2, 3, 4, 11, 12, 13, 21, 22].map((n) => n + ordinal(n)), ['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '22nd']);
});
