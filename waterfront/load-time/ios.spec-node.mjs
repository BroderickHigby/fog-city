import test from 'node:test';
import assert from 'node:assert/strict';
import { appleTouch, guardedDecoder } from './ios.mjs';

test('iPhone, WKWebView and desktop-mode iPad differ from Mac and Android', () => {
  for (const userAgent of ['AppleWebKit (iPhone) Mobile', 'iPad; CPU OS', 'iPod']) assert.ok(appleTouch({ userAgent }));
  assert.ok(appleTouch({ userAgent: 'Macintosh AppleWebKit', maxTouchPoints: 5 }));
  assert.equal(appleTouch({ userAgent: 'Macintosh AppleWebKit', maxTouchPoints: 0 }), false);
  assert.equal(appleTouch({ userAgent: 'Android AppleWebKit', maxTouchPoints: 5 }), false);
  assert.equal(appleTouch(), false);
});

/** A pool whose answers the test gives by hand, and a page thread that counts what it had to do itself. */
function pool(t) {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const jobs = [], done = { here: 0 };
  const decoder = guardedDecoder({
    decodeGltfBufferAsync: (count, size, bytes) => new Promise((resolve, reject) => { jobs.push({ answer: () => resolve(Uint8Array.from(bytes)), reject }); }),
    decodeGltfBuffer(target, count, size, bytes, mode, filter) {
      assert.deepEqual([count, size, mode, filter], [2, 2, 'ATTRIBUTES', 'NONE']);
      done.here++;
      target.set(bytes);
    },
  });
  const bytes = Uint8Array.of(4, 3, 2, 1);
  return { jobs, done, bytes, read: () => decoder.decodeGltfBufferAsync(2, 2, bytes, 'ATTRIBUTES', 'NONE'), wait: (s) => t.mock.timers.tick(s * 1000) };
}
/** Lets the promises of a finished job run. */
const turn = () => new Promise((resolve) => setImmediate(resolve));

test('a silent pool falls back to the same bytes and filters and stops receiving new jobs', async (t) => {
  const { jobs, done, bytes, read, wait } = pool(t);
  const open = [read(), read()];
  wait(3.5);
  await turn();
  assert.equal(done.here, 0);
  wait(0.5);
  assert.deepEqual(await Promise.all(open), [bytes, bytes]);
  assert.deepEqual(await read(), bytes);
  assert.equal(jobs.length, 2);
  assert.equal(done.here, 3);
});

test('a slow pool that still answers keeps all its jobs, also after a quiet minute', async (t) => {
  const { jobs, done, bytes, read, wait } = pool(t);
  const open = Array.from({ length: 6 }, read);
  for (const job of jobs) { wait(3); job.answer(); await turn(); } // (the last one waits 18 seconds)
  assert.deepEqual(await Promise.all(open), open.map(() => bytes));
  wait(60);
  const later = read();
  wait(3);
  jobs.at(-1).answer();
  assert.deepEqual(await later, bytes);
  assert.equal(jobs.length, 7);
  assert.equal(done.here, 0);
});

test('an answer that comes after the pool was given up changes nothing', async (t) => {
  const { jobs, bytes, read, wait } = pool(t);
  const open = [read(), read()];
  wait(4);
  assert.deepEqual(await Promise.all(open), [bytes, bytes]);
  jobs[0].answer();
  jobs[1].reject(Error('late'));
  await turn();
  assert.deepEqual(await read(), bytes);
});

test('healthy workers stay asynchronous and a real decode rejection is not masked', async () => {
  const decoder = guardedDecoder({
    decodeGltfBufferAsync(count) {
      return count ? Promise.resolve(Uint8Array.of(count)) : Promise.reject(Error('bad data'));
    },
    decodeGltfBuffer() { assert.fail('unexpected inline decode'); },
  });
  assert.deepEqual(await decoder.decodeGltfBufferAsync(1), Uint8Array.of(1));
  await assert.rejects(decoder.decodeGltfBufferAsync(0), /bad data/);
});
