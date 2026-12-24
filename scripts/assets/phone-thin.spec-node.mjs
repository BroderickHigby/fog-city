import assert from 'node:assert/strict';
import test from 'node:test';
import { seenFrom } from './phone-seen.mjs';
import { facesOf, fewerLeaves, nearest, partsOf, thin } from './phone-thin.mjs';

/** A closed box, every side with corners of its own, fronts to the outside. */
function box(x0, y0, z0, x1, y1, z1, p = [], index = []) {
  const v = (i) => [i & 1 ? x1 : x0, i & 2 ? y1 : y0, i & 4 ? z1 : z0];
  for (const side of [[0, 2, 3, 1], [4, 5, 7, 6], [0, 4, 6, 2], [1, 3, 7, 5], [0, 1, 5, 4], [2, 6, 7, 3]]) { // north, south, west, east, bottom, top
    const at = p.length / 3; for (const i of side) p.push(...v(i));
    index.push(at, at + 1, at + 2, at, at + 2, at + 3);
  }
  return { p, index };
}
const shape = ({ p, index }, both = false) => { const P = Float32Array.from(p), I = Uint32Array.from(index), chunks = [[0, I.length, -99, -99, -99, 99, 99, 99]]; return { p: P, index: I, chunks, both, faces: facesOf(P, I, chunks) }; };

test('a box has six faces; from the south only its south side and its top are seen', () => {
  for (const both of [false, true]) {
    const it = shape(box(-1, 0, -1, 1, 1, 1), both), [seen] = seenFrom([it], [[.13, 2.07, 12.3]]);
    assert.deepEqual([0, 1, 2, 3, 4, 5].map((side) => seen[it.faces[side * 2]]), [0, 1, 0, 0, 0, 1]);
  }
});

test('what stands behind a wall is not seen, and paint on the wall is', () => {
  const wall = shape(box(-9, 0, 0, 9, 9, 1)), hidden = shape(box(-1, 0, -3, 1, 2, -2)), paint = shape({ p: [-1, 1, .99, 1, 1, .99, 1, 2, .99], index: [0, 1, 2] }, true);
  const [, a, b] = seenFrom([wall, hidden, paint], [[0, 2, 12], [3, 2, 9]]);
  assert.ok(a.every((v) => v === 0)); assert.equal(b[0], 1);
  assert.ok(seenFrom([wall, hidden], [[0, 2, -12]])[1].some((v) => v === 1), 'it is seen from the other side');
});

test('it looks to all four sides, and close shapes are cut, not dropped', () => {
  for (const [x, z] of [[8, 0], [-8, 0], [0, 8], [0, -8]]) assert.ok(seenFrom([shape(box(x - 1, 0, z - 1, x + 1, 2, z + 1))], [[0, 1, 0]])[0].some((v) => v));
  const floor = shape({ p: [-50, 0, -50, 50, 0, 50, 50, 0, -50], index: [0, 1, 2] });
  assert.equal(seenFrom([floor], [[1, 1.5, 0]])[0][0], 1);
});

test('loose parts and the way to the race', () => {
  const two = box(5, 0, 0, 6, 1, 1, ...Object.values(box(0, 0, 0, 1, 1, 1))), parts = partsOf(two.p, two.index);
  assert.equal(new Set(parts).size, 2); assert.ok(parts.slice(0, 12).every((v) => v === parts[0]));
  assert.equal(nearest([[0, 0], [10, 0]], 9, 3, 12, 5), 3);
});

test('thinning takes a flat grid down to few triangles and keeps its corners', async () => {
  const { MeshoptSimplifier } = await import('meshoptimizer'); await MeshoptSimplifier.ready;
  const p = [], index = [], N = 10;
  for (let z = 0; z <= N; z++) for (let x = 0; x <= N; x++) p.push(x, 0, z);
  for (let z = 0; z < N; z++) for (let x = 0; x < N; x++) { const a = z * (N + 1) + x; index.push(a, a + N + 1, a + 1, a + 1, a + N + 1, a + N + 2); }
  const made = thin({ p: Float32Array.from(p) }, index, .02);
  assert.ok(made.length / 3 < 20, `${made.length / 3}`);
  for (const corner of [0, N, N * (N + 1), (N + 1) ** 2 - 1]) assert.ok(made.includes(corner));
});

test('fewer leaves cover as much, and never grow by more than they may', () => {
  const p = [], index = [];
  for (let i = 0; i < 100; i++) { const n = p.length / 3; p.push(i * 3, 0, 0, i * 3 + 1, 0, 0, i * 3, 1, 0); index.push(n, n + 1, n + 2); }
  const half = [...p], kept = fewerLeaves(half, index, .5);
  assert.equal(kept.length, 150); assert.ok(Math.abs(half[kept[1] * 3] - half[kept[0] * 3] - Math.SQRT2) < 1e-6);
  const shy = [...p], few = fewerLeaves(shy, index, .25, 1.15);
  assert.equal(few.length, 75); assert.ok(Math.abs(shy[few[1] * 3] - shy[few[0] * 3] - 1.15) < 1e-6);
});
