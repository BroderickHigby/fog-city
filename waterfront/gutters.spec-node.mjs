import test from 'node:test';
import assert from 'node:assert/strict';
import { CURB_BASE_LIFT, GUTTER_M, curbSegment, gutterGeometry } from './curbs.mjs';

const at = (s) => ({ x: 100 + s, z: 50, nx: 0, nz: 1, width: 2.35, s, y: CURB_BASE_LIFT, outerY: CURB_BASE_LIFT });

test('a gutter lies on the road side of the curb, just over the asphalt, facing up', () => {
  const g = gutterGeometry([curbSegment(at(0), at(2.5)), curbSegment(at(2.5), at(5))], 24);
  assert.equal(g.count, 8);
  assert.equal(Math.min(...g.indices), 24);
  const p = (i) => [0, 1, 2].map((k) => g.positions[i * 3 + k]);
  for (let i = 0; i < 8; i++) {
    const [, y, z] = p(i);
    assert.ok(z >= 50 - GUTTER_M - 1e-4 && z <= 50.02, 'from two feet into the road to just behind the curb face');
    assert.ok(y - 0.2 > 0.005 && y - 0.2 < 0.03, `${y - 0.2} m over the asphalt: no flicker, no step`);
    assert.ok(g.slab[i * 2 + 1] < 0, 'marked as gutter for the concrete shader');
  }
  for (let t = 0; t < g.indices.length; t += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => p(g.indices[t + k] - 24));
    assert.ok((b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]) !== 0);
  }
});

test('on a street that falls to the side the gutter follows the ground', () => {
  const tilt = (s) => ({ ...at(s), outerY: CURB_BASE_LIFT + 0.235 });
  const g = gutterGeometry([curbSegment(tilt(0), tilt(2.5))]);
  assert.ok(Math.abs(g.positions[1] - (CURB_BASE_LIFT - 0.01 - 0.06)) < 1e-5);
});
