// Session.picture(): the game is let go also when its hold times out (CodeRabbit on PR 249).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { mkdtempSync } from 'node:fs';
import { Session } from './session.mjs';

/** A page whose first evaluate (the hold for the picture) fails, as a call that ran out of time does. */
function fakePage() {
  const calls = [];
  const pt = { held: false, drawn: false, hold(on) { this.held = on; }, drawing() { return this.drawn; }, draw(on) { this.drawn = on; }, frames: () => Promise.resolve() };
  return {
    calls, pt,
    evaluate(fn) {
      calls.push('evaluate');
      // (the page runs the call; the first one ends with a timeout after the hold is set)
      const was = globalThis.window;
      globalThis.window = { __pt: pt };
      try {
        const out = fn();
        if (calls.length === 1) return Promise.resolve(out).then(() => { throw new Error('The page did not answer for 60 s'); });
        return Promise.resolve(out);
      } finally { globalThis.window = was; }
    },
    screenshot() { calls.push('screenshot'); return Promise.resolve(); },
  };
}

test('a picture whose hold times out lets the game go, and the error reaches the caller', async () => {
  const s = new Session(null, { out: mkdtempSync(path.join(os.tmpdir(), 'pt-session-')), name: 't' });
  const page = fakePage();
  s.page = page;
  s.gone = new Promise(() => {});
  page.pt.drawn = false;
  await assert.rejects(() => s.picture('x'), /did not answer/);
  assert.deepEqual(page.calls, ['evaluate', 'evaluate'], 'no picture, but the second call lets go');
  assert.equal(page.pt.held, false, 'the game is no longer held');
  assert.equal(page.pt.drawn, false, 'drawing is back as it was');
  assert.equal(s.pictures.length, 0);
});
