import test from 'node:test';
import assert from 'node:assert/strict';
import { cardPadAction, padCardOpen } from './pad.mjs';

test('on a card, pad A starts (or retries) and pad B closes', () => {
  assert.equal(cardPadAction('intro', { a: true }), 'start');
  assert.equal(cardPadAction('intro', { b: true }), 'close');
  assert.equal(cardPadAction('result', { a: true }), 'start');
  assert.equal(cardPadAction('result', { b: true }), 'close');
  assert.equal(cardPadAction('intro', {}), null);
});

test('with no card, A and B stay the game’s own (horn, get out)', () => {
  for (const phase of ['free', 'count', 'run']) {
    assert.equal(cardPadAction(phase, { a: true }), null);
    assert.equal(cardPadAction(phase, { b: true }), null);
    assert.equal(padCardOpen(phase), false);
  }
  assert.equal(padCardOpen('intro'), true);
  assert.equal(padCardOpen('result'), true);
});
