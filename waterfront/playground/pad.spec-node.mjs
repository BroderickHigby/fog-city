import test from 'node:test';
import assert from 'node:assert/strict';
import { cardPadAction } from './pad.mjs';

test('X takes the line at the marker, as it takes a rider; on the result A plays again, B and X close it', () => {
  assert.equal(cardPadAction('intro', { x: true }), 'start');
  assert.equal(cardPadAction('result', { a: true }), 'start');
  assert.equal(cardPadAction('result', { b: true }), 'close');
  assert.equal(cardPadAction('result', { x: true }), 'close');
  assert.equal(cardPadAction('intro', {}), null);
  assert.equal(cardPadAction('result', {}), null);
});

test('X in a run is the way out of it, at any time (held down, loops/hold.mjs; issue 491)', () => {
  for (const phase of ['count', 'run']) assert.equal(cardPadAction(phase, { x: true }), 'leave');
});

test('what is left stays the game’s own: the driving buttons A and B, and a rider', () => {
  for (const phase of ['free', 'count', 'run']) {
    assert.equal(cardPadAction(phase, { a: true }), null);
    assert.equal(cardPadAction(phase, { b: true }), null);
  }
  assert.equal(cardPadAction('free', { x: true }), null);
  // (the line at a marker is no card: it goes when the car drives on, and takes no driving button away meanwhile, issue 518)
  assert.equal(cardPadAction('intro', { a: true }), null);
  assert.equal(cardPadAction('intro', { b: true }), null);
});
