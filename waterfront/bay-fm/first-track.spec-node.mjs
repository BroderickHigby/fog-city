import test from 'node:test';
import assert from 'node:assert/strict';
import { NATIVE_OPENING, mp3Seconds, nativeMusic, startFirstTrack, startNativeOpening } from './first-track.mjs';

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

// --- WebKit: the opening from memory, the rest once the street is on screen -------------------------------

// A media element as far as the native opening uses it: setting `src` resets the time and then fires
// `emptied` and `loadedmetadata`; setting `currentTime` fires `seeked`. Tests move the clock with `_time`.
class Player extends EventTarget {
  _src = ''; _time = 0; loop = false; paused = true; plays = 0;
  get src() { return this._src; }
  set src(value) {
    this._src = value;
    this._time = 0;
    setImmediate(() => { this.dispatchEvent(new Event('emptied')); this.dispatchEvent(new Event('loadedmetadata')); });
  }
  get currentTime() { return this._time; }
  set currentTime(value) { this._time = value; setImmediate(() => this.dispatchEvent(new Event('seeked'))); }
  async play() { this.paused = false; this.plays++; this.dispatchEvent(new Event('playing')); }
  pause() { this.paused = true; this.dispatchEvent(new Event('pause')); }
}

function nativeRadio(t, { total = 3_000_000, status = 206, hold = () => false } = {}) {
  const player = new Player();
  const calls = [], created = [], revoked = [], fallback = [], fades = [], held = [];
  let made = 0;
  t.mock.method(URL, 'createObjectURL', blob => { const url = 'blob:' + ++made; created.push({ url, size: blob.size, type: blob.type }); return url; });
  t.mock.method(URL, 'revokeObjectURL', url => revoked.push(url));
  t.mock.method(globalThis, 'fetch', (url, options) => {
    const [, from, to] = options.headers.Range.match(/^bytes=(\d+)-(\d*)$/);
    const end = to === '' ? total - 1 : Math.min(Number(to), total - 1);
    calls.push({ url, range: options.headers.Range, priority: options.priority, signal: options.signal });
    const answer = { status, headers: new Headers({ 'Content-Range': 'bytes ' + from + '-' + end + '/' + total }),
      arrayBuffer: async () => {
        const bytes = new Uint8Array(end - Number(from) + 1);
        if (Number(from) === 0) bytes.set([0xff, 0xfb, 0xb0, 0x00]); // (MPEG-1 Layer III, 192 kbps, 44.1 kHz)
        return bytes.buffer;
      } };
    if (!hold(calls.length)) return Promise.resolve(answer);
    return new Promise(resolve => held.push(() => resolve(answer)));
  });
  return { player, calls, created, revoked, fallback, fades, held };
}
const settle = async () => { for (let i = 0; i < 12; i++) await flush(); };

test('WebKit, early press: silence at once, the 21 s opening from memory, the rest once the street shows', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const f = nativeRadio(t);
  let shown = false;
  const stop = startNativeOpening(f.player, 'song.mp3', at => f.fallback.push(at),
    { shown: () => shown, fade: async (level, seconds) => { f.fades.push([level, seconds]); } });
  t.after(stop);
  // The press's play() has a source to unlock: half a minute of silence, never looped (a short loop hung WebKit on Linux).
  assert.deepEqual(f.created[0], { url: 'blob:1', size: 44 + 2 * 8000 * NATIVE_OPENING.silenceS, type: 'audio/wav' });
  assert.ok(NATIVE_OPENING.silenceS >= 20);
  assert.equal(f.player.src, 'blob:1');
  assert.equal(f.player.loop, false);
  f.player.play();
  assert.deepEqual(f.calls.map(c => [c.range, c.priority]), [['bytes=0-' + (NATIVE_OPENING.prefix - 1), 'high']]);
  await settle();
  // The opening, from memory, from its start; the silence is released.
  assert.deepEqual(f.created[1], { url: 'blob:2', size: NATIVE_OPENING.prefix, type: 'audio/mpeg' });
  assert.equal(f.player.src, 'blob:2');
  assert.equal(f.player.plays, 2);
  assert.deepEqual(f.revoked, ['blob:1']);
  assert.deepEqual(f.fades, []);
  // The opening plays 21.8 s; the player at 3 s: nothing more until the street is on screen.
  f.player._time = 3;
  t.mock.timers.tick(5000); await settle();
  assert.equal(f.calls.length, 1);
  shown = true;
  f.player._time = 7.5;
  t.mock.timers.tick(500); await settle();
  // The rest in one request, then the whole song from memory at the same place, faded out and in.
  assert.equal(f.calls[1].range, 'bytes=' + NATIVE_OPENING.prefix + '-');
  assert.deepEqual(f.created[2], { url: 'blob:3', size: 3_000_000, type: 'audio/mpeg' });
  assert.equal(f.player.src, 'blob:3');
  assert.equal(f.player.currentTime, 7.5);
  assert.equal(f.player.paused, false);
  assert.deepEqual(f.fades, [[0, NATIVE_OPENING.fadeS], [1, NATIVE_OPENING.fadeS]]);
  assert.deepEqual(f.revoked, ['blob:1', 'blob:2']);
  assert.deepEqual(f.fallback, []);
  assert.ok(performance.getEntriesByName('radio move').length >= 2);
  // The whole song's address lives until the player leaves it.
  f.player.src = 'next.mp3'; await settle();
  assert.deepEqual(f.revoked, ['blob:1', 'blob:2', 'blob:3']);
});

test('WebKit: an opening that runs low asks for the rest early, and the URL takes over before it can end', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const f = nativeRadio(t, { hold: n => n === 2 });
  startNativeOpening(f.player, 'song.mp3', at => f.fallback.push(at), { shown: () => false });
  f.player.play();
  await settle();
  f.player._time = 15.9; // (5.9 s left)
  t.mock.timers.tick(500); await settle();
  assert.equal(f.calls[1].range, 'bytes=' + NATIVE_OPENING.prefix + '-');
  // Still downloading with 0.45 s left: the URL plays on from here (no `ended`, which would skip the song).
  f.player._time = 21.4;
  f.player.dispatchEvent(new Event('timeupdate')); await settle();
  assert.deepEqual(f.fallback, [21.4]);
  assert.equal(f.calls[1].signal.aborted, true);
  assert.deepEqual(f.revoked, ['blob:1', 'blob:2']);
  f.held[0](); await settle();
  assert.equal(f.created.length, 2);
});

test('WebKit: a server that ignores ranges hands the song to the native player from its start', async t => {
  const f = nativeRadio(t, { status: 200 });
  startNativeOpening(f.player, 'song.mp3', at => f.fallback.push(at));
  f.player.play();
  await settle();
  assert.deepEqual(f.fallback, [0]);
  assert.deepEqual(f.revoked, ['blob:1']);
});

test('WebKit: skipping the song during its opening cancels the request and releases the memory', async t => {
  const f = nativeRadio(t, { hold: () => true });
  const stop = startNativeOpening(f.player, 'song.mp3', at => f.fallback.push(at));
  f.player.play();
  stop();
  f.player.src = 'next.mp3';
  f.held[0](); await settle();
  assert.equal(f.calls[0].signal.aborted, true);
  assert.deepEqual(f.revoked, ['blob:1']);
  assert.deepEqual(f.fallback, []);
  assert.equal(f.player.src, 'next.mp3');
});

test('startFirstTrack uses the native opening only for an early press on WebKit, unless it is turned off', t => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', { value: { vendor: 'Apple Computer, Inc.', userAgent: '' }, configurable: true });
  t.after(() => Object.defineProperty(globalThis, 'navigator', original));
  const f = nativeRadio(t, { hold: () => true });
  assert.equal(startFirstTrack(f.player, 'song.mp3', () => {}, false), null);
  assert.equal(startFirstTrack(f.player, 'song.mp3', () => {}, true, { nativeOpening: false }), null);
  assert.equal(f.calls.length, 0);
  const stop = startFirstTrack(f.player, 'song.mp3', () => {}, true);
  assert.equal(typeof stop, 'function');
  assert.equal(f.player.src, 'blob:1');
  assert.equal(f.calls[0].range, 'bytes=0-' + (NATIVE_OPENING.prefix - 1));
  stop();
});

test('the opening plays for its bytes at the first frame\'s bit rate, after any ID3 tag', () => {
  const frame = [0xff, 0xfb, 0xb0, 0x00]; // (192 kbps)
  const plain = new Uint8Array(192000 / 8 * 10); plain.set(frame);
  assert.equal(mp3Seconds(plain), 10);
  const tagged = new Uint8Array(10 + 95 + 24000); tagged.set([0x49, 0x44, 0x33, 4, 0, 0, 0, 0, 0, 95]); tagged.set(frame, 105);
  assert.equal(mp3Seconds(tagged), 1);
  assert.equal(mp3Seconds(new Uint8Array(40000)), 1); // (no header: as if 320 kbps)
});

test('WebKit: if the opening ends first (a long task held the timers), the URL goes on from its end', async t => {
  const f = nativeRadio(t, { hold: n => n === 2 });
  const stop = startNativeOpening(f.player, 'song.mp3', at => f.fallback.push(at), { shown: () => true });
  f.player.play();
  await settle();
  assert.equal(f.calls.length, 2);
  f.player._time = 136.8; // (Chromium: at the end of the data the clock jumps to the length in the Info frame)
  assert.equal(stop.ended(), true);
  assert.deepEqual(f.fallback, [NATIVE_OPENING.prefix * 8 / 192000]);
  assert.equal(f.calls[1].signal.aborted, true);
  assert.equal(stop.ended(), false); // (once)
});

test('WebKit: on a line so slow that the silence ends before the opening is here, the URL plays the song from its start', async t => {
  const f = nativeRadio(t, { hold: () => true });
  const stop = startNativeOpening(f.player, 'song.mp3', at => f.fallback.push(at));
  f.player.play();
  f.player._time = NATIVE_OPENING.silenceS;
  assert.equal(stop.ended(), true); // (not the next song)
  assert.deepEqual(f.fallback, [0]);
  assert.equal(f.calls[0].signal.aborted, true);
  assert.deepEqual(f.revoked, ['blob:1']);
});

test('WebKit: the guard for the opening\'s end leaves the whole song alone in a late move', async t => {
  const f = nativeRadio(t, { hold: n => n === 2 });
  // (the opening is 21.845 s; the guard watches its last 0.5 s, but only on timeupdate, every 250 ms or so)
  const late = 21.5;
  const stop = startNativeOpening(f.player, 'song.mp3', at => f.fallback.push(at), {
    shown: () => true,
    fade: async level => { if (level === 1) f.player.dispatchEvent(new Event('timeupdate')); },
  });
  t.after(stop);
  f.player.play();
  await settle();
  assert.equal(f.player.src, 'blob:2');
  f.player._time = late;
  f.held[0](); await settle();
  // A timeupdate as the whole song fades in: still the whole song, at the same place.
  assert.equal(f.player.src, 'blob:3');
  assert.equal(f.player.currentTime, late);
  assert.deepEqual(f.fallback, []);
  assert.deepEqual(f.revoked, ['blob:1', 'blob:2']);
});

test('WebKit: a player error in the move to the whole song goes on from the move\'s place, not from 0', async t => {
  const f = nativeRadio(t, { hold: n => n === 2 });
  const stop = startNativeOpening(f.player, 'song.mp3', at => f.fallback.push(at), { shown: () => true });
  t.after(stop);
  f.player.play();
  await settle();
  f.player._time = 12;
  // The whole song does not load: an error before its metadata, while the player's clock reads 0.
  f.player.addEventListener('emptied', () => {
    if (f.player.src === 'blob:3') f.player.dispatchEvent(new Event('error'));
  });
  f.held[0](); await settle();
  assert.deepEqual(f.fallback, [12]);
  assert.deepEqual(f.revoked, ['blob:1', 'blob:2', 'blob:3']);
});
