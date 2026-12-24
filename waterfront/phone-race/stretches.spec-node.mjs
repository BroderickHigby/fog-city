import assert from 'node:assert/strict';
import test from 'node:test';
import { stretches } from './stretches.mjs';

const list = (...rows) => rows.map(([start, count, on = true]) => ({ start, count, on }));
const cut = (pieces, most = 9, gap = 100) => { const out = [], n = stretches(pieces, out, most, gap); return out.slice(0, 2 * n); };

test('neighbors go in one draw, and a small gap does not cut it', () => {
  assert.deepEqual(cut(list([0, 30], [30, 60], [90, 9])), [0, 99]);
  assert.deepEqual(cut(list([0, 30], [30, 60, false], [90, 9])), [0, 99]);
  assert.deepEqual(cut(list([0, 30], [30, 600, false], [630, 9])), [0, 30, 630, 639]);
});

test('hidden pieces at the ends stay out, and nothing gives nothing', () => {
  assert.deepEqual(cut(list([0, 30, false], [30, 60], [90, 9, false])), [30, 90]);
  assert.deepEqual(cut(list([0, 30, false])), []);
  assert.deepEqual(cut([]), []);
});

test('never more draws than there are meshes: then the gaps may be larger, and every piece is still drawn', () => {
  const pieces = []; for (let i = 0; i < 40; i++) pieces.push({ start: i * 1000, count: 10 + i, on: i % 3 !== 1 });
  for (const most of [1, 2, 5, 12]) {
    const got = cut(pieces, most); assert.ok(got.length / 2 <= most);
    for (const p of pieces) if (p.on) assert.ok(got.some((v, i) => i % 2 === 0 && v <= p.start && got[i + 1] >= p.start + p.count));
  }
});
