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

/** The highest corner within `m` of (x, z), and how much of the air's color it takes. */
function near(x, z, m) {
  const f = (i) => file.readFloatLE(8 + i * 4);
  let high = 0, haze = 0;
  for (let i = 0; i < corners; i++) {
    const at = [0, 1, 2].map((k) => file.readInt16LE(32 + i * 8 + k * 2) * f(k) + f(3 + k));
    if (Math.hypot(at[0] - x, at[2] - z) < m && at[1] > high) { high = at[1]; haze = file[32 + corners * 8 + i * 4 + 3]; }
  }
  return { high, haze };
}

test('the Golden Gate Bridge stands in its place: two towers of 227 m, its cables between them, less haze on it than on the land', () => {
  for (const [x, z] of [[-7415, -2049], [-7540, -3323]]) {
    const tower = near(x, z, 40);
    assert.ok(Math.abs(tower.high - 227) < 1.5 && tower.haze > 0 && tower.haze < 200, JSON.stringify(tower));
  }
  const middle = near(-7478, -2686, 60).high; // (the cables come down to 4 m over the road)
  assert.ok(middle > 70 && middle < 90, `${middle}`);
});

test('the Bay Bridge stands behind the Ferry Building: its first tower of 160 m, and the deck over the end of the street', () => {
  assert.ok(Math.abs(near(697, 527, 40).high - 160) < 2, `${near(697, 527, 40).high}`);
  const deck = near(560, 688, 40).high; // (between the tower and the shore, with the cables on their way down)
  assert.ok(deck > 60 && deck < 110, `${deck}`);
});
