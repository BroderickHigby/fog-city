import test from 'node:test';
import assert from 'node:assert/strict';
import { rimShape } from './rim-shape.mjs';

for (const out of [1, -1]) test(`a rim that looks to ${out > 0 ? '+x' : '-x'}: whole, light, inside its place, and its faces look outward`, () => {
  const from = -.11, to = .09, { position: p, normal: n, color, index } = rimShape({ radius: .28, from, to, out }), corners = p.length / 3, face = out > 0 ? to : from;
  assert.ok([...p, ...n, ...color].every(Number.isFinite)); assert.equal(n.length, p.length); assert.equal(color.length, p.length); assert.ok(index.every((i) => i >= 0 && i < corners));
  assert.ok(index.length / 3 < 700, `${index.length / 3} triangles`); assert.ok(color.every((v) => v >= 0 && v <= 1));
  for (let i = 0; i < corners; i++) { const [x, y, z] = p.slice(i * 3, i * 3 + 3); assert.ok(x > from - 1e-9 && x < to + 1e-9 && Math.hypot(y, z) < .2801); assert.ok(Math.abs(Math.hypot(...n.slice(i * 3, i * 3 + 3)) - 1) < 1e-6); }
  let seen = 0;
  for (let i = 0; i < index.length; i += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => p.slice(index[i + k] * 3, index[i + k] * 3 + 3)), u = b.map((v, k) => v - a[k]), w = c.map((v, k) => v - a[k]), f = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
    if (Math.hypot(...f) < 1e-9) continue;
    assert.ok(f.reduce((sum, v, k) => sum + v * n[index[i] * 3 + k], 0) > 0, `triangle ${i / 3} looks the wrong way`); if (f[0] * out > 0) seen += Math.hypot(...f) / 2;
  }
  assert.ok(seen > .2, 'most of it can be seen from outside'); assert.ok(p.some((v, i) => i % 3 === 0 && Math.abs(v - face) < 1e-9), 'the lip lies at the outer face');
});
