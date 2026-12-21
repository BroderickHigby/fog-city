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

test('a silent worker falls back to the same bytes and filters and stops receiving new jobs', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let jobs = 0;
  const decoder = guardedDecoder({
    decodeGltfBufferAsync() { jobs++; return new Promise(() => {}); },
    decodeGltfBuffer(target, count, size, bytes, mode, filter) {
      assert.deepEqual([count, size, mode, filter], [2, 2, 'ATTRIBUTES', 'NONE']);
      target.set(bytes);
    },
  });
  const bytes = Uint8Array.of(4, 3, 2, 1);
  const read = () => decoder.decodeGltfBufferAsync(2, 2, bytes, 'ATTRIBUTES', 'NONE');
  const first = read();
  t.mock.timers.tick(4001);
  assert.deepEqual(await first, bytes);
  assert.deepEqual(await read(), bytes);
  assert.equal(jobs, 1);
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
