import test from 'node:test';
import assert from 'node:assert/strict';
import { createCaptions } from './captions.mjs';

test('captions are off at first, and the choice is remembered', () => {
  const kept = new Map(), store = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v) };
  const c = createCaptions(store);
  assert.equal(c.on(), false); assert.equal(c.toggle(), true);
  assert.equal(createCaptions(store).on(), true);
  c.toggle(); assert.equal(createCaptions(store).on(), false);
});

test('without a store they still work', () => {
  const c = createCaptions({ getItem() { throw Error(); }, setItem() { throw Error(); } });
  assert.equal(c.on(), false); assert.equal(c.toggle(), true); assert.equal(c.on(), true);
});
