import assert from 'node:assert/strict';
import test from 'node:test';
import { bathhouse, touringBaths } from './entry.js';
import { X, Z } from './site.mjs';

test('tour hints follow the walker from poolside to Point Lobos and back', () => {
  assert.equal(touringBaths(null), false);
  const walker = { x: X - 11.5, z: Z + 51 };
  assert.equal(touringBaths(walker), true);
  walker.x = X + 20;
  for (const [z, touring] of [[93, true], [133, false], [130, true]]) {
    walker.z = Z + z;
    assert.equal(touringBaths(walker), touring);
  }
});

test('a failed approach offers recovery once while a direct visit reports its own failure', async () => {
  const error = new Error('missing hall');
  const errors = [];
  let requests = 0;
  const stream = () => bathhouse({}, false, () => 0, e => errors.push(e), async () => { requests++; throw error; });
  const near = { position: { x: X, z: Z } };
  const baths = stream();
  baths.update(0, { position: { x: X + 1500, z: Z } });
  assert.equal(requests, 0);
  baths.update(1, near);
  baths.update(2, near);
  await assert.rejects(baths.load(), error);
  baths.update(3, near);
  assert.equal(requests, 1);
  assert.deepEqual(errors, [error]);
  await assert.rejects(stream().load(), error);
  assert.equal(requests, 2);
  assert.equal(errors.length, 1);
});
