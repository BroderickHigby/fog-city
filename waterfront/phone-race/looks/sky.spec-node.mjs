import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { SUN } from './sky-light.mjs';

const file = fs.readFileSync(new URL('./far-land.bin', import.meta.url)), corners = file.readUInt32LE(0), count = file.readUInt32LE(4);

test('the sun is above the horizon, in the southwest, and a unit vector', () => {
  assert.ok(Math.abs(Math.hypot(...SUN) - 1) < 1e-9);
  assert.ok(SUN[0] < 0 && SUN[1] > .3 && SUN[2] > 0);
});

test('far shores: small, whole, every index names a corner', () => {
  const wide = corners > 65535 ? 4 : 2;
  assert.equal(file.length, 32 + corners * 12 + count * wide);
  assert.ok(count / 3 < 20000 && file.length < 300000);
  for (let i = 0; i < count; i++) assert.ok((wide === 4 ? file.readUInt32LE(32 + corners * 12 + i * 4) : file.readUInt16LE(32 + corners * 12 + i * 2)) < corners);
});

test('Alcatraz stands in its place', () => {
  const f = (i) => file.readFloatLE(8 + i * 4);
  let high = 0;
  for (let i = 0; i < corners; i++) {
    const [x, y, z] = [0, 1, 2].map((k) => file.readInt16LE(32 + i * 8 + k * 2) * f(k) + f(3 + k));
    if (Math.hypot(x + 2560, z + 3500) < 500) high = Math.max(high, y);
  }
  assert.ok(high > 40 && high < 90, `${high}`);
});
