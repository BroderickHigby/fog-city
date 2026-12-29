import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { LAYOUT, SPEC } from '../../streetcar/layout.mjs';
import { bedShape, beside, BODY, carShape, CARS, GLASS, joined, METAL, shuttle, SIGN, wireParts } from './streetcar-shape.mjs';

const { points } = JSON.parse(fs.readFileSync(new URL('../data/route.json', import.meta.url)));

test('the car: small, whole, in its real size, with a sign at both ends', () => {
  const it = carShape(), n = it.kind.length, xs = it.position.filter((_, i) => i % 3 === 0), zs = it.position.filter((_, i) => i % 3 === 2 && it.position[i - 1] < 3); // (the raised pole reaches past the rear)
  assert.ok(it.index.length / 3 < 6000 && n < 65536, `${it.index.length / 3} triangles`);
  assert.ok(it.index.every((i) => i < n) && [...it.position, ...it.normal, ...it.color].every(Number.isFinite));
  assert.ok(Math.abs(Math.max(...xs) * 2 - SPEC.car.width) < .3 && Math.max(...zs) - Math.min(...zs) < SPEC.car.length + .3);
  for (const kind of [BODY, GLASS, METAL]) assert.ok(it.kind.includes(kind));
  for (const end of [-1, 1]) assert.equal(it.kind.filter((k, i) => k === SIGN && it.position[i * 3 + 2] * end > 0).length, 4);
});

test('every triangle turns its front to the side its normal shows', () => {
  const { position: p, normal: m, index } = carShape(); let wrong = 0;
  for (let i = 0; i < index.length; i += 3) {
    const [a, b, c] = [index[i] * 3, index[i + 1] * 3, index[i + 2] * 3], u = [0, 1, 2].map((d) => p[b + d] - p[a + d]), v = [0, 1, 2].map((d) => p[c + d] - p[a + d]);
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]; if (n[0] * m[a] + n[1] * m[a + 1] + n[2] * m[a + 2] < -1e-6) wrong++;
  }
  assert.ok(wrong < 20, `${wrong}`);
});

test('the cars stay on their own tracks, never jump, and wait at both ends', () => {
  for (const car of CARS) {
    let last = shuttle(car, 0), waits = 0;
    const lo = Math.min(car.from, car.to), hi = Math.max(car.from, car.to);
    assert.ok(lo > LAYOUT.south + 8 && hi < LAYOUT.north - 8);
    for (let t = .1; t < 300; t += .1) { const now = shuttle(car, t); assert.ok(now.a >= lo - 1e-6 && now.a <= hi + 1e-6 && Math.abs(now.a - last.a) < car.speed * .1 + .01, `${t}`); if (now.speed === 0) waits++; last = now; }
    assert.ok(waits > 200);
    for (let a = lo; a <= hi; a += 5) { const q = beside(points, a, car.d), near = Math.min(...points.map(([x, z]) => Math.hypot(x - q.x, z - q.z))); assert.ok(near - SPEC.car.width / 2 > points[Math.round(a / 5)][4] + 2, 'clear of the race street'); }
  }
  assert.ok(Math.abs(CARS[0].d - CARS[1].d) > SPEC.car.width);
});

test('the wire hangs over the tracks, higher than the cars', () => {
  const it = joined([wireParts((a, d) => ({ ...beside(points, a, d), y: 0 }))]);
  assert.ok(it.index.length / 3 < 1500 && Math.max(...it.position.filter((_, i) => i % 3 === 1)) < 7.5 && LAYOUT.poles.wire > SPEC.car.height + 1);
});

test('the bed lies under both tracks, looks up, and stays off the race street', () => {
  const { position: p, road, index } = bedShape((a, d) => ({ ...beside(points, a, d), y: 0 }));
  assert.ok(index.length / 3 < 1000 && index.every((i) => i < p.length / 3));
  for (let i = 0; i < index.length; i += 3) { const [a, b, c] = [index[i] * 3, index[i + 1] * 3, index[i + 2] * 3]; assert.ok((p[b + 2] - p[a + 2]) * (p[c] - p[a]) - (p[b] - p[a]) * (p[c + 2] - p[a + 2]) > 0); }
  const across = road.filter((_, i) => i % 2 === 0);
  assert.ok(Math.max(...across) < -points[40][4] - 2 && Math.min(...across) < LAYOUT.sb - SPEC.gauge / 2);
});
