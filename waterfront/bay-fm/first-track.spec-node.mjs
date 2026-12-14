import test from 'node:test';
import assert from 'node:assert/strict';
import { nativeMusic, startFirstTrack } from './first-track.mjs';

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
  const start = early => startFirstTrack(player, 'song.mp3', time => fallback.push(time), early);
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

test('an early start streams a prefix and continues byte for byte, without blocking the street', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const f = radio(t);
  const prefix = 768 * 1024;
  const ranges = [];
  const output = [];
  f.buffer.appendBuffer = chunk => output.push(chunk.length);
  fetch.mock.mockImplementation(async (_, options) => {
    const offset = ranges.length ? prefix : 0;
    ranges.push(options.headers.Range);
    const size = offset ? 35 : prefix;
    const range = 'bytes ' + offset + '-' + (offset + size - 1) + '/' + (prefix + 35);
    return new Response(new Uint8Array(size), { status: 206, headers: { 'Content-Range': range } });
  });
  f.start(true); f.open(); await flush();
  f.buffer.dispatchEvent(new Event('updateend')); await flush();
  t.mock.timers.tick(14999); await flush();
  assert.deepEqual(ranges, ['bytes=0-786431']);
  assert.equal(f.ended(), false);
  t.mock.timers.tick(1); await flush();
  f.buffer.dispatchEvent(new Event('updateend')); await flush();
  assert.deepEqual(ranges, ['bytes=0-786431', 'bytes=786432-']);
  assert.deepEqual(output, [prefix, 35]);
  assert.deepEqual(f.fallback, []);
  assert.equal(f.ended(), true);
});

test('use native audio on WebKit, including mobile browsers with their own branding', () => {
  assert.ok(nativeMusic({ vendor: 'Apple Computer, Inc.' }));
  assert.ok(nativeMusic({ userAgent: 'Mozilla/5.0 (iPhone) AppleWebKit/605.1.15 CriOS/142.0 Mobile' }));
  assert.ok(nativeMusic({ userAgent: 'Mozilla/5.0 (Macintosh) AppleWebKit/605.1.15 Version/18.0 Safari/605.1.15' }));
  assert.equal(nativeMusic({ userAgent: 'Mozilla/5.0 (Macintosh) AppleWebKit/537.36 Chrome/141.0 Safari/537.36' }), false);
});
