import test from 'node:test';
import assert from 'node:assert/strict';
import { cardStep, menuCardKey, focusIndexAfter } from './menu-card.mjs';

const card = { day: '2026-12-14', rule: { id: 'clear' }, streak: 1, best: 7038, until: '11:59:32', ready: true, running: false, online: false, boardOn: false, stepsDone: 4 };

test('the countdown alone does not build the card again', () => {
  assert.equal(menuCardKey(card), menuCardKey({ ...card, until: '11:59:31' }));
});

test('a new day, streak, best, start state or board state builds it again', () => {
  for (const change of [{ day: '2026-12-15' }, { rule: { id: 'fog' } }, { streak: 2 }, { best: 9000 }, { ready: false }, { running: true }, { online: true }, { boardOn: true }, { stepsDone: 0 }]) {
    assert.notEqual(menuCardKey(card), menuCardKey({ ...card, ...change }), JSON.stringify(change));
  }
});

test('the focus goes to the same button of the new card', () => {
  assert.equal(focusIndexAfter(1, 2), 1);
  assert.equal(focusIndexAfter(3, 2), 1);
  assert.equal(focusIndexAfter(-1, 2), -1);
  assert.equal(focusIndexAfter(0, 0), -1);
});

test('left and right go between the two buttons of the card, up and down belong to the start menu', () => {
  assert.deepEqual(['ArrowRight', 'ArrowLeft'].map(cardStep), [1, -1]);
  for (const key of ['ArrowUp', 'ArrowDown', 'Enter', 'Escape', ' ', 'a', 'constructor']) assert.equal(cardStep(key), 0, key);
});
