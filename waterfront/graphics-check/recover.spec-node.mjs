import test from 'node:test';
import assert from 'node:assert/strict';
import { watchGraphics, lighterAddress } from './recover.mjs';
import { findContext } from './check.mjs';

function setup(t, retry = true) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const canvas = new EventTarget(), page = new EventTarget();
  const notices = [], count = { retries: 0, resumes: 0 };
  let lost = false;
  const watch = watchGraphics({ canvas, page, gl: { isContextLost: () => lost },
    notify: msg => notices.push(msg), resume: () => count.resumes++,
    canRetry: () => retry, retry: () => count.retries++ });
  return {
    watch, count, notices,
    drop: () => { lost = true; },
    signal() {
      lost = true;
      const loss = new Event('webglcontextlost', { cancelable: true });
      canvas.dispatchEvent(loss);
      assert.equal(loss.defaultPrevented, true);
    },
    recover() { lost = false; canvas.dispatchEvent(new Event('webglcontextrestored')); },
    hide(hidden) { page.hidden = hidden; page.dispatchEvent(new Event('visibilitychange')); },
  };
}

test('lost before the WebKit event: pause once and resume without a reload', t => {
  const x = setup(t);
  x.drop();
  assert.equal(x.watch.paused(), true);
  x.signal();
  assert.equal(x.notices.length, 1);
  t.mock.timers.tick(5500);
  x.recover();
  assert.equal(x.watch.paused(), false);
  t.mock.timers.tick(8000);
  assert.deepEqual(x.count, { retries: 0, resumes: 1 });
});

test('persistent loss waits for six foreground seconds, then retries once', t => {
  const x = setup(t);
  x.signal();
  x.hide(true);
  t.mock.timers.tick(180000);
  x.hide(false);
  t.mock.timers.tick(5999);
  assert.equal(x.count.retries, 0);
  t.mock.timers.tick(180000);
  assert.equal(x.count.retries, 1);
  x.watch.dispose();
  x.hide(false);
  t.mock.timers.tick(12000);
  assert.equal(x.count.retries, 1);
});

test('a ride or retry keeps the manual button and can still recover', t => {
  const x = setup(t, false);
  x.signal();
  t.mock.timers.tick(20000);
  assert.match(x.notices.at(-1), /Try again/);
  x.recover();
  assert.deepEqual(x.count, { retries: 0, resumes: 1 });
});

test('a rejected start cannot resume an animation loop that never started', t => {
  const x = setup(t);
  assert.equal(x.watch.startupFailed(), false);
  x.signal();
  assert.equal(x.watch.startupFailed(), true);
  x.recover();
  t.mock.timers.tick(6001);
  assert.deepEqual(x.count, { retries: 1, resumes: 0 });
});

test('retry keeps offline settings, selected start, path and hash on both transports', () => {
  for (const prefix of ['fogcity-game://local/', 'https://example.test/nested/']) {
    const url = lighterAddress(prefix + '?mp=0&view=ferry&quality=high&analytics=off#drive');
    assert.equal(url, prefix + '?mp=0&view=ferry&quality=low&analytics=off&graphicsRetry=1#drive');
    assert.equal(lighterAddress(url), url);
  }
});

test('low on iOS retains one non-MSAA context, with stencil and the original fallback ladder', () => {
  const gl = {}, calls = [];
  const r = findContext(() => ({ getContext(_, options) {
    calls.push(options);
    return options.powerPreference === 'default' ? gl : null;
  } }), undefined, { shadows: false, reuse: true });
  assert.equal(r.context, gl);
  assert.equal(calls.length, 2);
  assert.ok(calls.every(x => x.antialias === false && x.stencil));
});
