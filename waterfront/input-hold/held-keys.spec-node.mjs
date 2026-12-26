import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { keepDrivingKeys } from './held-keys.mjs';

const DRIVING = new Set(['shift', 'w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' ']);

test('W and A held through a reset that clears the keys stay held', () => {
  const keys = new Set(['w', 'a']);
  const out = keepDrivingKeys(keys, DRIVING, () => { keys.clear(); return 'reset'; });
  assert.equal(out, 'reset');
  assert.deepEqual([...keys].sort(), ['a', 'w']);
});

test('a key that is not a driving key is let go, and nothing is added', () => {
  const keys = new Set(['h', 'w']);
  keepDrivingKeys(keys, DRIVING, () => keys.clear());
  assert.deepEqual([...keys], ['w']);
  const none = new Set();
  keepDrivingKeys(none, DRIVING, () => none.clear());
  assert.equal(none.size, 0);
});

test('main.js: R keeps the driving keys through the reset', () => {
  const main = readFileSync(new URL('../main.js', import.meta.url), 'utf8');
  const recover = main.match(/function recover\(\) \{[^\n]*\}/)?.[0] ?? '';
  assert.match(recover, /keepDrivingKeys\(keys, controls,/);
});
