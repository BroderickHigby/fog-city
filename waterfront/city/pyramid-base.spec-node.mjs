import test from 'node:test';
import assert from 'node:assert/strict';
import { PYRAMID_BASE, pyramidBaseMesh } from './pyramid-base.mjs';

test('the pyramid tower stands on legs: every face looks outward, between the plaza and the skirt', () => {
  const { position: p, normal: n, color } = pyramidBaseMesh();
  assert.equal(n.length, p.length); assert.equal(color.length, p.length);
  assert.ok(p.length / 9 < 1000, 'triangles ' + p.length / 9);
  let front = 0;
  for (let i = 0; i < p.length; i += 9) {
    const e = [0, 1, 2].map(k => p[i + 3 + k] - p[i + k]), f = [0, 1, 2].map(k => p[i + 6 + k] - p[i + k]);
    const c = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]];
    const area = Math.hypot(...c);
    assert.ok(area > 1e-6);
    assert.ok((c[0] * n[i] + c[1] * n[i + 1] + c[2] * n[i + 2]) / area > 0.999, 'winding matches the normal');
    if (Math.abs(n[i + 1]) < 1e-6 && (p[i] - PYRAMID_BASE.x) * n[i] + (p[i + 2] - PYRAMID_BASE.z) * n[i + 2] > PYRAMID_BASE.legs - 0.01) front++;
  }
  assert.equal(front, 4 * PYRAMID_BASE.modules * 2 * 2, 'two legs a module on all four sides');
  // Inside the skirt (26.5 m), so the legs never stick out past the building.
  for (let i = 0; i < p.length; i += 3) {
    assert.ok(Math.max(Math.abs(p[i] - PYRAMID_BASE.x), Math.abs(p[i + 2] - PYRAMID_BASE.z)) < 26.5);
    assert.ok(p[i + 1] >= PYRAMID_BASE.foot && p[i + 1] <= PYRAMID_BASE.head);
  }
});
