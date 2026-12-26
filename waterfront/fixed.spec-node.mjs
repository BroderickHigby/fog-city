import test from 'node:test';
import assert from 'node:assert/strict';
import { fixed, pointKey } from './fixed.mjs';

let n = 7;
const random = () => (n = Math.imul(n, 1103515245) + 12345 >>> 0) / 4294967296;

test('fixed gives the numbers that toFixed gives, near ties and for odd values too', () => {
  const values = [0, -0, 1e-9, -1e-9, .005, 1.005, 2.675, 12.345, -12.345, 1e15 + .5, 9.007e15, 1e21, NaN, Infinity, -Infinity];
  for (let i = 0; i < 60000; i++) {
    const size = 10 ** (random() * 7 - 2), x = (random() - .5) * size;
    values.push(x, Math.round(x * 100) / 100, (Math.round(x * 100) + .5) / 100, (Math.round(x * 1e4) + .5) / 1e4);
  }
  for (const digits of [0, 1, 2, 3, 4, 6]) for (const x of values) {
    const want = +x.toFixed(digits), got = fixed(x, digits);
    if (!Object.is(want, got)) assert.fail(`${x} to ${digits}: ${got}, not ${want}`);
  }
});

test('pointKey is one number for one millimeter of ground', () => {
  const text = (x, z) => `${+x.toFixed(3)},${+z.toFixed(3)}`, keys = new Map();
  for (let i = 0; i < 60000; i++) {
    const x = (random() - .5) * (i % 3 ? 30 : 24000), z = (random() - .5) * (i % 3 ? 30 : 24000);
    for (const [a, b] of [[x, z], [x + 1e-7, z], [Math.round(x * 100) / 100, Math.round(z * 100) / 100], [(Math.round(x * 1000) + .5) / 1000, z]]) {
      const key = pointKey(a, b), want = text(a, b);
      assert.equal(keys.get(key) ?? want, want);
      keys.set(key, want);
    }
  }
  assert.equal(new Set(keys.values()).size, keys.size);
});
