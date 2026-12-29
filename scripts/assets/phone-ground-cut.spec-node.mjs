import assert from 'node:assert/strict';
import test from 'node:test';
import { cut, readPicture, shore } from './phone-ground-cut.mjs';

const dry = shore(readPicture(new URL('../../waterfront/fishermans-wharf/shore-mask.png', import.meta.url)));
const area = (list) => list.reduce((sum, [a, b, c]) => sum + ((b[0] - a[0]) * (c[2] - a[2]) - (c[0] - a[0]) * (b[2] - a[2])) / 2, 0);

test('ground away from the shore stays as it is, and open water has none', () => {
  const inland = [[-3000, 1, -1000], [-2990, 1, -1000], [-3000, 1, -990]];
  assert.equal(cut(inland, dry)[0], inland);
  let wet = 0; for (let x = -2570; x < -1650; x += 20) for (let z = -1835; z < -1310; z += 20) { const tri = [[x, 0, z], [x + 9, 0, z], [x, 0, z + 9]]; if (!cut(tri, dry).length) wet++; }
  assert.ok(wet > 100);
});

test('on the shore the pieces cover the land, keep their side up and stay in the plane', () => {
  let seen = 0;
  for (let x = -2500; x < -1700 && seen < 12; x += 11) for (let z = -1800; z < -1350 && seen < 12; z += 13) {
    const tri = [[x, x * .01, z], [x, x * .01, z + 10], [x + 10, x * .01 + .1, z]], parts = cut(tri, dry), whole = area([tri]);
    if (parts.length < 2) continue;
    seen++; let land = 0, all = 0;
    for (let i = .25; i < 10; i += .25) for (let j = .25; i + j < 10; j += .25) { all++; if (dry(x + i, z + j) >= 0) land++; }
    assert.ok(Math.abs(area(parts) / whole - land / all) < .1, `${area(parts) / whole} of the ground, ${land / all} of it is land`);
    for (const part of parts) { assert.ok(area([part]) * whole >= 0); for (const [px, py] of part) assert.ok(Math.abs(py - px * .01) < 1e-9); }
  }
  assert.equal(seen, 12);
});
