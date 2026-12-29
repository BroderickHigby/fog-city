import assert from 'node:assert/strict';
import test from 'node:test';
import { barrier, barrierPlaces, board, curbTop, HEIGHT_M, LENGTH_M } from './barrier-shape.mjs';

test('the barrier and the board are light, and every face looks outward', () => {
  assert.ok(barrier().index.length / 3 <= 50 && board().index.length / 3 <= 40);
  const { position: p, normal: n, index } = barrier(), xs = p.filter((_, i) => i % 3 === 0), ys = p.filter((_, i) => i % 3 === 1), zs = p.filter((_, i) => i % 3 === 2);
  assert.ok(Math.abs(Math.max(...xs)) < 1e-9 && Math.max(...ys) === HEIGHT_M && Math.max(...zs) * 2 <= LENGTH_M);
  const mid = [(Math.min(...xs) + Math.max(...xs)) / 2, HEIGHT_M * .5, 0];
  for (const i of index) { const out = [0, 1, 2].reduce((sum, d) => sum + (p[i * 3 + d] - mid[d]) * n[i * 3 + d], 0); assert.ok(out > 0, `corner ${i}`); }
});

test('white and orange take turns, and only corners carry chevrons, on every second barrier', () => {
  const row = (from, corner, turn) => Array.from({ length: 6 }, (_, i) => ({ x: from + i * 1.9, z: 0, heading: Math.PI / 2, corner, turn }));
  const places = barrierPlaces([...row(0, false, 0), ...row(100, true, 1), ...row(200, true, -1)]);
  assert.deepEqual(places.slice(0, 4).map((p) => p.orange), [true, false, true, false]);
  assert.deepEqual(places.map((p) => p.sign).join(), '0,0,0,0,0,0,0,1,0,1,0,1,0,-1,0,-1,0,-1');
  assert.equal(places[6].turned, Math.PI / 2); assert.equal(places[12].turned, Math.PI * 1.5);
});

test('the height of the curb is found beside it and nowhere else', () => {
  const top = curbTop([{ a: { x: 0, z: 0, y: 1 }, b: { x: 10, z: 0, y: 2 }, len: 10 }]);
  assert.ok(Math.abs(top(5, .3) - 1.5) < 1e-9); assert.equal(top(5, 2), null);
});
