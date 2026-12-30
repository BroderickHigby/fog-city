// node --test waterfront/trainer/start.spec-node.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { START_SECONDS, START_WATTS, legsGoing, legsStart, startHint, focusAfterConnect } from './start.mjs';

test('start screen: an easy spin starts the drive, a stop or a twitch does not', () => {
  let held = 0;
  for (let i = 0; i < 100; i++) held = legsGoing(held, 45, 1 / 60);
  assert.ok(held > START_SECONDS);
  assert.equal(legsGoing(held, 0, 1 / 60), 0);
  assert.equal(legsGoing(1.4, START_WATTS - 1, 1 / 60), 0);
  assert.equal(startHint(0), '');
  assert.equal(startHint(44.6), '45 W');
});

test('start screen: an easy spin does not take away the open FTP question; hard pedalling still starts', () => {
  assert.equal(legsStart({ spun: 2, pushed: 0, asking: false }), true);
  assert.equal(legsStart({ spun: 9, pushed: 0, asking: true }), false);
  assert.equal(legsStart({ spun: 9, pushed: 2, asking: true }), true);
  assert.equal(legsStart({ spun: 1, pushed: 1, asking: false }), false);
});

test('start screen: after pairing the focus leaves the connect button, so A on the controller starts', () => {
  const button = { getClientRects: () => [{}] }, body = {}, other = {}, next = { disabled: false, getClientRects: () => [{}] };
  assert.equal(focusAfterConnect({ active: button, button, body, next }), next);
  assert.equal(focusAfterConnect({ active: body, button, body, next }), next);
  assert.equal(focusAfterConnect({ active: other, button, body, next }), null, 'a player who moved on keeps the focus');
  assert.equal(focusAfterConnect({ active: button, button, body, next: button }), null);
  assert.equal(focusAfterConnect({ active: button, button, body, next: { ...next, disabled: true } }), null);
  assert.equal(focusAfterConnect({ active: button, button, body, next: { ...next, getClientRects: () => [] } }), null, 'hidden while driving');
});
