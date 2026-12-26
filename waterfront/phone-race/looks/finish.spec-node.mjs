import assert from 'node:assert/strict';
import test from 'node:test';
import { arch, BANNER, KIND, line } from './finish-shape.mjs';

test('the arch is light, leaves the road free and every letter stands in front of the cloth', () => {
  const { position: p, normal, kind, index } = arch(6.55);
  assert.ok(index.length / 3 < 3000 && kind.length < 65536 && kind.length * 3 === p.length && normal.length === p.length && p.every(Number.isFinite));
  for (let i = 0; i < kind.length; i++) {
    const [x, y, z] = p.slice(i * 3, i * 3 + 3);
    if (Math.abs(x) < 5.7) assert.ok(y > BANNER.low - .05, `something hangs at ${x}, ${y}`);
    if (kind[i] === KIND.LETTER) assert.ok(Math.abs(z) > .27 && Math.abs(x) < 3 && y > BANNER.low + BANNER.band && y < BANNER.high - BANNER.band / 2);
  }
});

test('flat faces look to the side they are seen from', () => {
  const { position: p, normal: n, kind, index } = arch(6.55);
  for (let i = 0; i < index.length; i += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => p.slice(index[i + k] * 3, index[i + k] * 3 + 3)), u = b.map((v, k) => v - a[k]), w = c.map((v, k) => v - a[k]);
    const cross = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], own = n.slice(index[i] * 3, index[i] * 3 + 3);
    assert.ok(cross[0] * own[0] + cross[1] * own[1] + cross[2] * own[2] > 0, `triangle ${i / 3} of kind ${kind[index[i]]}`);
  }
});

test('the checkered line follows the road', () => {
  const { position: p, index } = line(5, (x, z) => 2 + x * .02 + z * .05);
  assert.equal(index.length / 3, 40);
  for (let i = 0; i < p.length; i += 3) { assert.ok(Math.abs(p[i]) <= 5 && Math.abs(p[i + 2]) <= .75); assert.ok(Math.abs(p[i + 1] - 2 - p[i] * .02 - p[i + 2] * .05) < 1e-9); }
});
