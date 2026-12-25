import test from 'node:test';
import assert from 'node:assert/strict';
import { createUnusedWindow, REST_AFTER_MS, REST_FPS } from './unused-window.mjs';

/** A window with a clock of its own: frames(n) counts the pictures of n frames at 60 a second. */
function setup({ pad = null, rest } = {}) {
  let now = 0; const on = {};
  const view = { navigator: { getGamepads: () => [pad] }, performance: { now: () => now }, addEventListener: (name, f) => { on[name] = f; } };
  const unused = createUnusedWindow({ view, rest });
  return { unused, on, frames(n) { let drawn = 0; for (let i = 0; i < n; i++) { now += 1000 / 60; if (!unused.skip(now)) drawn++; } return drawn; } };
}

test('a window without the keyboard goes on for ten seconds, then draws a few pictures a second, and all of them again with it', () => {
  const { unused, on, frames } = setup();
  assert.equal(frames(60), 60);
  on.blur();
  assert.equal(frames((REST_AFTER_MS / 1000) * 60 - 2), (REST_AFTER_MS / 1000) * 60 - 2);
  assert.equal(unused.resting(), false);
  frames(4);
  const second = frames(60);
  assert.ok(second >= REST_FPS - 3 && second <= REST_FPS, `${second} pictures`);
  assert.equal(unused.resting(), true);
  on.focus();
  assert.equal(unused.resting(), false);
  assert.equal(frames(60), 60);
});

test('it never rests with a pad, or while the page may not (it loads, or it is measured)', () => {
  for (const kind of [{ pad: {} }, { rest: () => false }]) { const { on, frames } = setup(kind); on.blur(); assert.equal(frames(1200), 1200); }
});
