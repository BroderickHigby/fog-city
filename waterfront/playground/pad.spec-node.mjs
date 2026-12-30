import test from 'node:test';
import assert from 'node:assert/strict';
import { cardPadAction, meantForMarker } from './pad.mjs';

test('X takes the line at the marker, as it takes a rider; on the result A plays again, B and X close it', () => {
  assert.equal(cardPadAction('intro', { x: true }), 'start');
  assert.equal(cardPadAction('result', { a: true }), 'start');
  assert.equal(cardPadAction('result', { b: true }), 'close');
  assert.equal(cardPadAction('result', { x: true }), 'close');
  assert.equal(cardPadAction('intro', {}), null);
  assert.equal(cardPadAction('result', {}), null);
});

test('X at a marker is never lost: a mission that is called out there has the button once its line can have been read', () => {
  assert.equal(meantForMarker({ seen: true }), true);
  assert.equal(meantForMarker({ seen: false, unread: true }), true, 'the mission’s line has just come');
  assert.equal(meantForMarker({ seen: false, unread: false }), false, 'its line has stood for a while, or somebody talks: the marker’s line is not on the screen');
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
