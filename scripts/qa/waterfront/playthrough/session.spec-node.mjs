// Session.picture() and close(): the game is let go also when a call for a picture times out, a page that does not
// answer the release stops the session, and the last look at close takes no pictures (CodeRabbit on PR 249).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { mkdtempSync } from 'node:fs';
import { Session } from './session.mjs';

/**
 * A page that runs each call on a fake `pt` (hold counts as the real one does). `fails(n)` says whether call n
 * (from 1) ends as a call that ran out of time does: the page did the work, the answer did not come.
 */
function fakePage(fails) {
  const calls = [];
  const pt = {
    held: 0, drawn: false, found: [],
    hold(on) { this.held = Math.max(0, this.held + (on ? 1 : -1)); }, drawing() { return this.drawn; }, draw(on) { this.drawn = on; }, frames: () => Promise.resolve(),
    t: 1, view() { return { ready: true, t: this.t }; }, takeFindings() { const f = this.found; this.found = []; return f; }, takeTrace: () => [],
  };
  let n = 0;
  return {
    calls, pt,
    evaluate(fn, arg) {
      calls.push('evaluate');
      n++;
      const was = globalThis.window;
      globalThis.window = { __pt: pt };
      try {
        const out = fn(arg);
        if (fails(n)) return Promise.resolve(out).then(() => { throw new Error('The page did not answer for 60 s'); });
        return Promise.resolve(out);
      } finally { globalThis.window = was; }
    },
    screenshot() { calls.push('screenshot'); return Promise.resolve(); },
  };
}

function session(page) {
  const s = new Session(null, { out: mkdtempSync(path.join(os.tmpdir(), 'pt-session-')), name: 't' });
  s.page = page;
  s.gone = new Promise(() => {});
  s.closed = 0;
  s.context = { close: () => { s.closed++; return Promise.resolve(); } };
  return s;
}

test('a picture whose hold times out lets the game go, and the error reaches the caller', async () => {
  const page = fakePage((n) => n === 1);
  const s = session(page);
  await assert.rejects(() => s.picture('x'), /did not answer/);
  assert.deepEqual(page.calls, ['evaluate', 'evaluate'], 'no picture, but the second call lets go');
  assert.equal(page.pt.held, 0, 'the game is no longer held');
  assert.equal(page.pt.drawn, false, 'drawing is back as it was');
  assert.equal(s.pictures.length, 0);
  assert.equal(s.stopped, null, 'the release worked: the session goes on');
});

test('a picture whose release gets no answer stops the session: later calls fail at once', async () => {
  const page = fakePage((n) => n >= 2);
  const s = session(page);
  assert.equal(await s.picture('x'), 't-x.jpg', 'the picture itself was taken');
  assert.match(String(s.stopped), /still held after a picture/);
  assert.equal(s.closed, 1, 'the browser context is closed');
  const asked = page.calls.length;
  await assert.rejects(() => s.view(), (e) => e.detail?.hang === true && /still held/.test(e.message));
  assert.equal(await s.picture('y'), null, 'no more pictures');
  const step = await s.step('a later step', () => s.view());
  assert.equal(step.ok, false);
  assert.match(step.error, /still held/);
  assert.equal(page.calls.length, asked, 'the page is not asked again');
});

test('the last look at close keeps the findings but takes no pictures', async () => {
  const page = fakePage(() => false);
  const s = session(page);
  page.pt.found = [{ type: 'softlock', x: 1, z: 2 }];
  await s.view();
  assert.equal(s.findings[0].picture, 't-finding-1-softlock.jpg', 'a look while the run plays takes a picture');
  assert.deepEqual(page.calls, ['evaluate', 'evaluate', 'screenshot', 'evaluate']);
  page.calls.length = 0;
  page.pt.found = [{ type: 'softlock', x: 3, z: 4 }];
  await s.close();
  assert.equal(s.findings.length, 2, 'the last finding is in the record');
  assert.equal(s.findings[1].picture, undefined);
  assert.deepEqual(page.calls, ['evaluate'], 'one look, no picture');
  assert.equal(s.closed, 1);
});

test('game time adds up over page loads: a reload starts the page clock at 0, the run and step times go on', async () => {
  const page = fakePage(() => false);
  const s = session(page);
  page.pt.t = 10; await s.view();
  const step = await s.step('a step over a reload', async () => {
    page.pt.t = 20; await s.view();
    page.pt.t = 2; await s.view(); // (the new page)
    page.pt.t = 5; await s.view();
  });
  assert.equal(s.simNow(), 25);
  assert.equal(step.simSeconds, 15, '10 s before the reload and 5 after');
  assert.equal(step.simStart, 10, 'simStart stays on the page clock (scenarios compare it with view.t)');
  assert.equal(s.report().simSeconds, 25);
  page.pt.t = 4.5; await s.view(); // (half a second back is not a new page)
  assert.equal(s.simNow(), 24.5);
});
