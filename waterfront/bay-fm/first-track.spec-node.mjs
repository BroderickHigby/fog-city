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

test('an early start streams the opening, more only when the decoder runs low, and the rest once the street is on screen', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const prefix = 384 * 1024, part = 256 * 1024, total = prefix + 3 * part + 35;
  let shown = false, bufferedEnd = 0;
  const player = Object.assign(new EventTarget(), { src: '', currentTime: 0 });
  const output = [], ranges = [];
  const buffer = Object.assign(new EventTarget(), {
    buffered: { get length() { return bufferedEnd > 0 ? 1 : 0; }, end: () => bufferedEnd },
    appendBuffer(chunk) { output.push(chunk.length); },
  });
  let stream, ended = false;
  const original = globalThis.MediaSource;
  t.after(() => { if (original) globalThis.MediaSource = original; else delete globalThis.MediaSource; });
  globalThis.MediaSource = class extends EventTarget {
    static isTypeSupported() { return true; }
    constructor() { super(); stream = this; }
    addSourceBuffer() { return buffer; }
    endOfStream() { ended = true; }
  };
  t.mock.method(URL, 'createObjectURL', () => 'blob:first');
  t.mock.method(URL, 'revokeObjectURL', () => {});
  t.mock.method(globalThis, 'fetch', async (_, options) => {
    const range = options.headers.Range;
    ranges.push(range);
    const [, from, to] = /^bytes=(\d+)-(\d*)$/.exec(range);
    const end = to ? Number(to) : total - 1, size = end + 1 - Number(from);
    return new Response(new Uint8Array(size), { status: 206, headers: { 'Content-Range': 'bytes ' + from + '-' + end + '/' + total } });
  });
  const fallback = [];
  const stop = startFirstTrack(player, 'song.mp3', time => fallback.push(time), true, { shown: () => shown, pollMs: 500 });
  t.after(stop);
  const appended = async () => { await flush(); buffer.dispatchEvent(new Event('updateend')); await flush(); };
  stream.dispatchEvent(new Event('sourceopen')); await flush();
  bufferedEnd = 16; // (what the opening holds once appended)
  await appended();
  // 16 s in the decoder and the player at the start: it waits, with no request and no watchdog.
  t.mock.timers.tick(9000); await flush();
  assert.deepEqual(ranges, ['bytes=0-' + (prefix - 1)]);
  assert.deepEqual(fallback, []);
  // Less than 6 s left: the next 256 kB, not the rest.
  player.currentTime = 10.5;
  t.mock.timers.tick(500); await flush();
  bufferedEnd = 26.7;
  await appended();
  assert.deepEqual(ranges, ['bytes=0-' + (prefix - 1), 'bytes=' + prefix + '-' + (prefix + part - 1)]);
  t.mock.timers.tick(500); await flush();
  assert.equal(ranges.length, 2);
  // The street is on screen: the rest in one request, then the stream ends.
  shown = true;
  t.mock.timers.tick(500); await flush();
  await appended();
  assert.deepEqual(ranges.slice(2), ['bytes=' + (prefix + part) + '-']);
  assert.deepEqual(output, [prefix, part, 2 * part + 35]);
  assert.deepEqual(fallback, []);
  assert.equal(ended, true);
});

test('use native audio on WebKit, including mobile browsers with their own branding', () => {
  assert.ok(nativeMusic({ vendor: 'Apple Computer, Inc.' }));
  assert.ok(nativeMusic({ userAgent: 'Mozilla/5.0 (iPhone) AppleWebKit/605.1.15 CriOS/142.0 Mobile' }));
  assert.ok(nativeMusic({ userAgent: 'Mozilla/5.0 (Macintosh) AppleWebKit/605.1.15 Version/18.0 Safari/605.1.15' }));
  assert.equal(nativeMusic({ userAgent: 'Mozilla/5.0 (Macintosh) AppleWebKit/537.36 Chrome/141.0 Safari/537.36' }), false);
});
