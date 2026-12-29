import test from 'node:test';
import assert from 'node:assert/strict';
import { spendLists } from './spent-lists.mjs';
import { Builder as MarinaBuilder } from './marina-landmarks/geometry.js';
import { Builder as SouthBuilder } from './south-waterfront/models.js';
import { Builder as BallparkBuilder } from './ballpark/geometry.mjs';
import { UvBuilder } from './marina-houses/surfaces.js';

const settled = () => new Promise((done) => setTimeout(done));
const RED = [1, 0, 0];

test('the lists stay for the code that called geometry(), and go after it', async () => {
  const b = { p: [1, 2, 3], c: [4, 5] };
  spendLists(b, 'p', 'c');
  assert.deepEqual(b.p, [1, 2, 3], 'still there in the same turn');
  b.p.push(4);
  await settled();
  assert.equal(b.p.length, 4);
  assert.equal(b.c.length, 2);
  assert.equal(b.p[0], undefined);
  assert.throws(() => b.p.push(1), /has made its geometry/);
  assert.throws(() => new Float32Array(b.p), /has made its geometry/, 'a second geometry fails: it would be all NaN');
});

test('a builder that starts again keeps its new lists', async () => {
  const b = { p: [1, 2, 3] };
  spendLists(b, 'p');
  b.p = [];
  await settled();
  b.p.push(7);
  assert.deepEqual(b.p, [7]);
});

for (const [name, make] of [
  ['marina', () => { const b = new MarinaBuilder(); b.quad([0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0], RED); return b; }],
  ['south waterfront', () => { const b = new SouthBuilder(); b.quad([0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0], RED); return b; }],
  ['ballpark', () => { const b = new BallparkBuilder(); b.quad([0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0], RED); return b; }],
  ['marina houses', () => { const b = new UvBuilder(); b.quad([0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0], RED); return b; }],
]) test(`${name}: the geometry is whole, the count stays, the lists go`, async () => {
  const b = make(), before = [...b.p];
  const g = b.geometry?.() ?? b.toGeometry();
  assert.deepEqual([...g.attributes.position.array], before);
  await settled();
  assert.equal(b.triangles, 2);
  assert.equal(b.p.length, before.length);
  assert.throws(() => b.geometry?.() ?? b.toGeometry(), /has made its geometry/);
  assert.deepEqual([...g.attributes.position.array], before, 'the geometry had its own copy');
});
