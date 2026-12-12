import test from 'node:test';
import assert from 'node:assert/strict';
import { startFirstTrack } from './first-track.mjs';

const flush = () => new Promise(resolve => setImmediate(resolve));

function radio(t, status = 200) {
  const player = Object.assign(new EventTarget(), { src: '', currentTime: 0 });
  const calls = [], fallback = [], chunks = [], revoked = [];
  const buffer = Object.assign(new EventTarget(), {
    buffered: { length: 1 }, appendBuffer(chunk) { chunks.push(...chunk); },
  });
  let stream, ended = false;
  const original = globalThis.MediaSource;
  t.after(() => {
    if (original) globalThis.MediaSource = original;
    else delete globalThis.MediaSource;
  });
  globalThis.MediaSource = class extends EventTarget {
    static isTypeSupported(mime) { return mime === 'audio/mpeg'; }
    constructor() { super(); stream = this; }
    addSourceBuffer(mime) { assert.equal(mime, 'audio/mpeg'); return buffer; }
    endOfStream() { ended = true; }
  };
  t.mock.method(URL, 'createObjectURL', () => 'blob:first');
  t.mock.method(URL, 'revokeObjectURL', url => revoked.push(url));
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    calls.push({ url, ...options });
    return { status, ok: status >= 200 && status < 300, body: new ReadableStream({ start(controller) {
      controller.enqueue(Uint8Array.of(1));
      controller.enqueue(Uint8Array.of(2));
      controller.close();
    } }) };
  });
  const start = () => startFirstTrack(player, 'song.mp3', time => fallback.push(time));
  return { player, buffer, start, fallback, calls, chunks, revoked,
    open() { stream.dispatchEvent(new Event('sourceopen')); }, ended: () => ended };
}

test('the selected song gets one immediate fetch and one append at a time', async t => {
  const f = radio(t);
  const stop = f.start();
  t.after(stop);
  assert.equal(f.calls.length, 1);
  assert.equal(f.calls[0].priority, 'high');
  assert.equal(f.calls[0].url, 'song.mp3');
  f.open(); await flush();
  assert.deepEqual(f.chunks, [1]);
  f.buffer.dispatchEvent(new Event('updateend')); await flush();
  assert.deepEqual(f.chunks, [1, 2]);
  assert.equal(f.ended(), false);
  f.buffer.dispatchEvent(new Event('updateend')); await flush();
  assert.equal(f.ended(), true);
  assert.deepEqual(f.fallback, []);
});

test('a partial response switches to native playback before any bytes are appended', async t => {
  const f = radio(t, 206);
  f.start(); f.open(); await flush();
  assert.deepEqual(f.fallback, [0]);
  assert.deepEqual(f.chunks, []);
  assert.equal(f.calls[0].signal.aborted, true);
});

test('skipping an opening song cancels its request and ignores late events', async t => {
  const f = radio(t);
  const stop = f.start();
  stop();
  f.player.src = 'next.mp3';
  f.open(); f.player.dispatchEvent(new Event('error')); await flush();
  assert.equal(f.calls[0].signal.aborted, true);
  assert.deepEqual(f.revoked, ['blob:first']);
  assert.deepEqual(f.chunks, []);
  assert.deepEqual(f.fallback, []);
});

test('decoder errors resume through native playback once at the last position', async t => {
  const f = radio(t);
  f.start(); f.open(); await flush();
  f.player.currentTime = 7.25;
  f.buffer.dispatchEvent(new Event('error'));
  f.player.dispatchEvent(new Event('error'));
  assert.deepEqual(f.fallback, [7.25]);
  assert.equal(f.calls[0].signal.aborted, true);
});

test('a missing sourceopen cannot leave the radio stuck on loading', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const f = radio(t);
  f.start();
  t.mock.timers.tick(8100);
  f.open(); await flush();
  assert.deepEqual(f.fallback, [0]);
  assert.deepEqual(f.chunks, []);
});

test('unsupported MP3 and denied blob URLs leave playback to the native player', t => {
  const f = radio(t);
  URL.createObjectURL = () => { throw Error('denied'); };
  assert.equal(f.start(), null);
  globalThis.MediaSource = undefined;
  assert.equal(f.start(), null);
  assert.equal(f.calls.length, 0);
  assert.equal(f.player.src, '');
});
