// The knock in the hand: node --test waterfront/phone-race/buzz.spec-node.mjs
import assert from 'node:assert/strict';
import test from 'node:test';
import { createBuzz } from './buzz.mjs';

test('the app gets one knock for many touches, and a harder one at once; a browser gets none', () => {
  const sent = []; let now = 0;
  const page = { webkit: { messageHandlers: { fogCity: { postMessage: (m) => sent.push(m) } } } }, buzz = createBuzz({ page, clock: () => now });
  assert.equal(buzz(.3), true); now = 30; assert.equal(buzz(.3), false); assert.equal(buzz(.8), true); now = 60; assert.equal(buzz(.5), false); now = 220; assert.equal(buzz(7), true);
  assert.deepEqual(sent, ['0.30', '0.80', '1.00'].map((detail) => ({ kind: 'buzz', detail })));
  assert.equal(createBuzz({ page: {} })(1), false); assert.equal(createBuzz({ page, on: false })(1), false);
  assert.equal(createBuzz({ page: { webkit: { messageHandlers: { fogCity: { postMessage() { throw Error('no'); } } } } } })(1), false);
});
