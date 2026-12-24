import assert from 'node:assert/strict';
import test from 'node:test';
import { watchGraphics } from './graphics-lost.mjs';

function stage({ at = 1e6, kept = {} } = {}) {
  const it = { now: at, reopened: 0, failed: 0, prevented: 0, page: Object.assign(new EventTarget(), { hidden: false }), canvas: new EventTarget() };
  const store = { getItem: (key) => kept[key] ?? null, setItem: (key, value) => { kept[key] = value; } };
  watchGraphics({ canvas: it.canvas, page: it.page, store, reopen: () => it.reopened++, fail: () => it.failed++, clock: () => it.now });
  it.look = (hidden) => { it.page.hidden = hidden; it.page.dispatchEvent(new Event('visibilitychange')); };
  it.lose = () => { const event = new Event('webglcontextlost', { cancelable: true }); it.canvas.dispatchEvent(event); it.prevented += event.defaultPrevented; };
  return it;
}

test('lost in play: the sentence and the button, and no new start by itself', () => {
  const it = stage(); it.lose();
  assert.deepEqual([it.failed, it.reopened, it.prevented], [1, 0, 1]);
});

test('lost while the player is in another app: the game opens again when they come back, not before', () => {
  const it = stage(); it.look(true); it.now += 5000; it.lose();
  assert.deepEqual([it.failed, it.reopened], [0, 0]);
  it.look(false); assert.deepEqual([it.failed, it.reopened], [0, 1]);
});

test('the browser tells it only after the return: it still opens again', () => {
  const it = stage(); it.look(true); it.now += 600000; it.look(false); it.now += 1500; it.lose();
  assert.deepEqual([it.failed, it.reopened], [0, 1]);
  const late = stage(); late.look(true); late.look(false); late.now += 5000; late.lose();
  assert.deepEqual([late.failed, late.reopened], [1, 0]);
});

test('twice within a minute is a stop', () => {
  const kept = {}, first = stage({ kept }); first.look(true); first.lose(); first.look(false); assert.equal(first.reopened, 1);
  const second = stage({ kept, at: 1e6 + 20000 }); second.look(true); second.look(false); second.lose(); assert.deepEqual([second.failed, second.reopened], [1, 0]);
  const later = stage({ kept, at: 1e6 + 120000 }); later.look(true); later.lose(); later.look(false); assert.deepEqual([later.failed, later.reopened], [0, 1]);
});
