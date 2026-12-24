import assert from 'node:assert/strict';
import test from 'node:test';
import { oncePerPicture, pictureOf } from './phone-street-pictures.mjs';

test('the numbers of a corner name a large, a small or a bump picture', () => {
  assert.equal(pictureOf(0, 0), null);
  assert.deepEqual(pictureOf(1, 0), ['a', 0]);
  assert.deepEqual(pictureOf(128, 0), ['a', 127]);
  assert.deepEqual(pictureOf(129, 0), ['b', 0]);
  assert.deepEqual(pictureOf(3, 1), ['n', 2]);
});

test('every picture in use is kept once, in its old order, and none that nothing wears', () => {
  const bytes = Buffer.from('wall' + 'door' + 'wall' + 'roof' + 'door'), at = (i) => [i * 4, 4];
  const pictures = { a: { layers: [0, 1, 2, 3, 4].map(at) }, b: { layers: [at(1)] }, n: { layers: [at(3), at(3)] } };
  const once = oncePerPicture(pictures, bytes, { a: new Set([0, 1, 2, 4]), b: new Set([0]), n: new Set([1]) });
  assert.deepEqual(once.a.layers, [0, 1]);
  assert.deepEqual([...once.a.to], [[0, 0], [1, 1], [2, 0], [4, 1]]);
  assert.deepEqual(once.b.layers, [0], 'each stack has its own copy: a stack is one size');
  assert.deepEqual([...once.n.to], [[1, 0]]);
});
