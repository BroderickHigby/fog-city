import test from 'node:test';
import assert from 'node:assert/strict';
import { cardPadAction } from './pad.mjs';

test('A takes the line at the marker and plays again; B and X close the result', () => {
  assert.equal(cardPadAction('intro', { a: true }), 'start');
  assert.equal(cardPadAction('result', { a: true }), 'start');
  assert.equal(cardPadAction('result', { b: true }), 'close');
  assert.equal(cardPadAction('result', { x: true }), 'close');
  assert.equal(cardPadAction('intro', {}), null);
  assert.equal(cardPadAction('result', {}), null);
});

test('X ends a run at any time, one press (issue 491)', () => {
  for (const phase of ['count', 'run']) assert.equal(cardPadAction(phase, { x: true }), 'leave');
});

test('what is left stays the game’s own: the horn, getting out, a rider', () => {
  for (const phase of ['free', 'count', 'run']) {
    assert.equal(cardPadAction(phase, { a: true }), null);
    assert.equal(cardPadAction(phase, { b: true }), null);
  }
  assert.equal(cardPadAction('free', { x: true }), null);
  // (the line at a marker is no card: it goes when the car drives on, and takes no button away meanwhile)
  assert.equal(cardPadAction('intro', { b: true }), null);
  assert.equal(cardPadAction('intro', { x: true }), null);
});
