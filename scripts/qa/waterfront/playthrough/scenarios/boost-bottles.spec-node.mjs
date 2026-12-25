import assert from 'node:assert/strict';
import test from 'node:test';
import { press } from './boost-bottles.mjs';

const MPH = 2.236936;
/** Notes of straight.page.js, one a step: 40 steps at `v` m/s, the button down for 5, and `add(k)` m/s on top in the k-th step after the press. */
const notes = (n, add, fired) => Array.from({ length: n }, (_, k) => {
  const after = k - 40, down = after >= 0 && after < 5;
  return [100 + k, 67 + (after >= 0 ? add(after) : 0), k, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, Number(down), Number(fired && after > 1 && after < 60)];
});

test('one press of the boost: the speed before it, what came on top, and its flame', () => {
  const full = press(notes(140, (k) => Math.min(12, k * .4), true));
  assert.deepEqual(full, { from: +(67 * MPH).toFixed(1), gain: +(12 * MPH).toFixed(1), flame: true });
  assert.deepEqual(press(notes(140, () => 0, false)), { from: full.from, gain: 0, flame: false });
  assert.equal(press(notes(120, (k) => k, true)), null, 'the try is still running');
  assert.equal(press(notes(39, () => 0, true)), null, 'the button was not down yet');
});

test('what comes long after the press is not the bottle\'s', () => {
  assert.equal(press(notes(260, (k) => (k > 95 ? 20 : 3), true)).gain, +(3 * MPH).toFixed(1));
});
