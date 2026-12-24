import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { MEMORY_SONG, besidePlace, mp3File, songFromMemory } from './memory-song.mjs';

const RATE = 8000, FRAME_S = 1152 / 48000, FRAME = 576; // (a slow sound output, and the frames of a 192 kbps song at 48 kHz)
const HEAD = [0xff, 0xfb, 0xb4, 0x64];
/** The music: a random sample for each place. */
function noise(i) {
  let n = Math.imul(i ^ i >>> 15, 0x2c1b3c6d);
  n = Math.imul(n ^ n >>> 12, 0x297a2d39);
  return ((n ^ n >>> 15) >>> 0) / 2 ** 32 - .5;
}

/** A song whose frames carry their number, a sound output with a clock of its own that decodes them, and a server with byte ranges. */
function radio(t, { frames = 5701, status = 206, hold = () => false, leavesOut = 0, decode = i => noise(i), rate = RATE, cores = 8 } = {}) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const file = new Uint8Array(frames * FRAME);
  for (let n = 0; n < frames; n++) file.set([...HEAD, n >> 8, n & 255], n * FRAME);
  let time = 0;
  const sources = [], calls = [], held = [], said = [];
  const context = {
    state: 'running', sampleRate: rate, get currentTime() { return time; },
    createBufferSource() {
      const source = { connect() {}, disconnect() {}, start(at, from) { Object.assign(source, { at, from, until: at + source.buffer.duration - from }); },
        stop(at = time) { source.until = Math.min(source.until, at); } };
      sources.push(source);
      return source;
    },
    async decodeAudioData(data) {
      const bytes = new Uint8Array(data), first = bytes[4] << 8 | bytes[5], out = first ? leavesOut : 0; // (it may leave out frames that need the one before)
      const samples = Float32Array.from({ length: (bytes.length / FRAME - out) * FRAME_S * rate }, (_, i) => decode((first + out) * FRAME_S * rate + i, first));
      return { sampleRate: rate, duration: samples.length / rate, getChannelData: () => samples, songFrom: (first + out) * FRAME_S };
    },
  };
  t.mock.method(globalThis, 'fetch', (url, { headers, signal }) => {
    const [, from, to] = headers.Range.match(/^bytes=(\d+)-(\d+)$/).map(Number), last = Math.min(to, file.length - 1);
    calls.push([from, last + 1 - from, signal]);
    const answer = { status, headers: new Headers({ 'Content-Range': `bytes ${from}-${last}/${file.length}` }), arrayBuffer: async () => file.slice(from, last + 1).buffer };
    return hold(calls.length) ? new Promise(resolve => held.push(() => resolve(answer))) : Promise.resolve(answer);
  });
  const f = { sources, calls, held, said, idle: false,
    /** Time goes by, in steps of a twentieth of a second. */
    async wait(s) {
      for (let i = 0; i < Math.round(s * 20); i++) {
        time += .05;
        for (const source of sources) if (time >= source.until && !source.over) { source.over = true; source.onended?.(); }
        t.mock.timers.tick(50);
        for (let k = 0; k < 8; k++) await new Promise(resolve => setImmediate(resolve));
      }
    },
    /** The page stands still, and the sound goes on. */
    stop(s) { time += s; },
    /** What sounds at the time `at`: the places of the song, one for each source that plays then. */
    sounding: at => sources.filter(s => at >= s.at && at < s.until).map(s => s.buffer.songFrom + s.from + at - s.at),
  };
  f.song = songFromMemory({ context, to: {}, url: 'song.mp3', idle: () => f.idle, cores });
  for (const name of ['playing', 'waiting', 'pause', 'ended', 'error']) f.song.addEventListener(name, () => said.push(name));
  f.song.play();
  t.after(() => f.song.close());
  return f;
}
const near = (a, b, by = .16) => // (a start is asked for a tenth of a second ahead)
  assert.ok(Math.abs(a - b) <= by, `${a} is not near ${b}`);
/** From one time to another exactly one source plays, and the song never jumps by as much as a sample. */
function steady(f, from, to, place = 0) {
  for (let at = from; at < to; at += .0101) {
    const here = f.sounding(at);
    assert.equal(here.length, 1, `${here.length} sources at ${at.toFixed(2)} s`);
    near(here[0], place + at - from, 1 / RATE);
  }
}

test('the song starts with its first five seconds and takes little of the line while the city loads', async t => {
  const f = radio(t);
  assert.deepEqual([f.song.paused, f.song.src, f.song.currentTime], [false, 'song.mp3', 0]);
  await f.wait(9);
  assert.deepEqual(f.said, ['playing']);
  near(f.song.currentTime, 9);
  near(f.song.duration, 136.824, 1e-6);
  assert.equal(f.song.readyState, 4);
  assert.ok(f.sources[0].at > .1); // (in time for the sound thread, so it begins exactly there)
  assert.equal(f.calls.length, 2); // 5.4 s, then 13.5 s more at once: 0.45 of 3.3 MB
  assert.equal(f.calls[0][1], MEMORY_SONG.firstBytes);
  near(f.calls[1][1] / FRAME * FRAME_S, 13.5, .3);
});

test('the whole song comes in parts, each one behind the other to the sample, and says when it is over', async t => {
  const f = radio(t);
  await f.wait(30);
  f.idle = true;
  await f.wait(106);
  assert.deepEqual(f.said, ['playing']);
  await f.wait(2);
  assert.deepEqual(f.said, ['playing', 'ended']);
  assert.deepEqual([f.song.ended, f.song.paused], [true, true]);
  const start = f.sources[0].at;
  steady(f, start, start + 136.8);
  const all = f.calls.reduce((sum, call) => sum + call[1], 0);
  assert.ok(all < 5701 * FRAME + f.calls.length * 9 * FRAME, `${all} bytes`); // (nothing twice but a few frames for each part)
});

test('once the line is idle the song asks for most of a minute at once: the city\'s late files fill the line soon', async t => {
  const f = radio(t, { hold: n => n === 4 });
  await f.wait(8);
  assert.equal(f.calls.length, 2);
  f.idle = true;
  await f.wait(1);
  assert.equal(f.calls.length, 3); // 19 s were here, 8 of them are over: 34 + 10.9 s more
  near(f.calls[2][1] / FRAME * FRAME_S, 45, .3);
  await f.wait(9);
  assert.equal(f.calls.length, 3);
  await f.wait(2);
  assert.equal(f.calls.length, 4);
  await f.wait(43); // (this one waits behind the late files)
  assert.deepEqual(f.said, ['playing']);
  f.held[0]();
  await f.wait(20);
  assert.deepEqual(f.said, ['playing']);
  steady(f, f.sources[0].at, f.sources[0].at + 82);
});

test('after a short stop of the page the next request also brings what is missing', async t => {
  const f = radio(t);
  await f.wait(10.5);
  f.stop(2.5);
  await f.wait(2);
  assert.equal(f.calls.length, 3);
  near(f.calls[2][1] / FRAME * FRAME_S, 10.9 + 2.2, .3);
  assert.deepEqual(f.said, ['playing']);
  steady(f, f.sources[0].at, f.sources[0].at + 14);
});

test('a slow computer keeps half a minute of music from the start', async t => {
  const f = radio(t, { cores: 4 });
  await f.wait(3);
  assert.deepEqual(f.calls.map(call => call[0]), [0, f.calls[1][0]]);
  near(f.calls[1][1] / FRAME * FRAME_S, 10.9 + 24.6, .3);
  f.stop(12);
  await f.wait(.4); // (just long enough to ask)
  f.stop(12);
  await f.wait(3);
  assert.deepEqual(f.said, ['playing']);
  steady(f, f.sources[0].at, f.sources[0].at + 30);
});

test('a page that stood still for seconds keeps half a minute from then on', async t => {
  const f = radio(t);
  await f.wait(3);
  f.stop(4);
  await f.wait(1);
  assert.equal(f.calls.length, 3); // (11 s are still here)
  near(f.calls[2][1] / FRAME * FRAME_S, 10.9 + 18.2, .4);
  await f.wait(20);
  assert.deepEqual(f.said, ['playing']);
  steady(f, f.sources[0].at, f.sources[0].at + 27);
});

test('a decoder that leaves out the first frames of a part does not move the song', async t => {
  const f = radio(t, { leavesOut: 2 });
  await f.wait(40);
  assert.deepEqual(f.said, ['playing']);
  steady(f, f.sources[0].at, f.sources[0].at + 39);
});

test('on an output with another rate than the song each part begins at a whole sample', async t => {
  const f = radio(t, { rate: 44100 / 6 }); // (176.4 samples a frame)
  await f.wait(40);
  assert.deepEqual(f.said, ['playing']);
  assert.ok(f.calls.length > 4);
  for (const [from] of f.calls) assert.equal(from / FRAME % 5, 0);
});

test('parts that do not fit are not played: the player must take the song at this place', async t => {
  const f = radio(t, { decode: (i, first) => noise(i + (first ? 77 : 0)) });
  await f.wait(3);
  assert.deepEqual(f.said, ['playing', 'error']);
  assert.ok(f.song.currentTime < 1);
  assert.deepEqual(f.sounding(3), []);
});

test('radio off and on: the song goes on where it was, and asks for nothing meanwhile', async t => {
  const f = radio(t);
  await f.wait(14);
  const { length } = f.calls;
  f.song.pause();
  assert.deepEqual([f.song.paused, f.said.at(-1)], [true, 'pause']);
  const at = f.song.currentTime;
  await f.wait(60);
  assert.equal(f.song.currentTime, at);
  assert.equal(f.calls.length, length);
  f.song.play();
  await f.wait(20);
  near(f.song.currentTime, at + 20);
  assert.deepEqual(f.said, ['playing', 'pause', 'playing']);
  const start = f.sources.find(s => s.at > 70).at;
  steady(f, start, start + 19, at);
});

test('the station went on while it was off: the song joins at a later place, here already or not', async t => {
  const f = radio(t);
  await f.wait(3);
  f.song.pause();
  f.song.currentTime = 9;
  f.song.play();
  await f.wait(1);
  near(f.song.currentTime, 10);
  f.song.pause();
  f.song.currentTime = 80;
  f.song.play();
  await f.wait(20);
  near(f.song.currentTime, 100);
  const start = f.sources.find(s => s.buffer.songFrom + s.from > 79).at;
  steady(f, start, start + 19, 80);
  assert.ok(f.calls.length < 6);
});

test('a jump back to music that is no longer here: it is asked for again', async t => {
  const f = radio(t, { frames: 1200 });
  await f.wait(24); // (the whole song has come, and its first part is gone)
  f.song.currentTime = 1;
  await f.wait(3);
  near(f.song.currentTime, 4);
});

test('a line that brings nothing: the song waits and goes on at the same place', async t => {
  const f = radio(t, { hold: n => n === 2 });
  await f.wait(8);
  assert.deepEqual(f.said, ['playing', 'waiting']);
  near(f.song.currentTime, 5.42);
  f.held[0]();
  await f.wait(6);
  assert.deepEqual(f.said, ['playing', 'waiting', 'playing']);
  near(f.song.currentTime, 11.4);
  steady(f, f.sources[1].at, f.sources[1].at + 5, f.song.currentTime - (14 - f.sources[1].at));
});

test('skipping the song stops everything and says nothing more', async t => {
  const f = radio(t, { hold: n => n === 2 });
  await f.wait(1);
  f.song.close();
  assert.equal(f.calls[1][2].aborted, true);
  f.held[0]();
  await f.wait(2);
  assert.deepEqual(f.said, ['playing']);
  assert.deepEqual(f.sounding(2), []);
});

test('without byte ranges the player must take the song from the start', async t => {
  const f = radio(t, { status: 200 });
  await f.wait(.1);
  assert.deepEqual([f.said, f.song.currentTime], [['error'], 0]);
});

test('the place of a new part: as it says, a frame late, or nowhere', () => {
  const part = (first, shift = 0) => ({ first, buffer: { sampleRate: RATE, getChannelData: () => Float32Array.from({ length: RATE }, (_, i) => noise(Math.round((first + shift) * RATE) + i)) } });
  assert.equal(besidePlace(part(0), part(.5), .7, FRAME_S), 0);
  near(besidePlace(part(0), part(.5, FRAME_S), .7, FRAME_S), -FRAME_S, 1e-9);
  near(besidePlace(part(0), part(.5, -2 * FRAME_S), .7, FRAME_S), 2 * FRAME_S, 1e-9);
  assert.equal(besidePlace(part(0), part(.5, .01), .7, FRAME_S), null);
});

test('the music of an MP3 file: after its tag and after the table about the file', () => {
  const plain = new Uint8Array(24000);
  plain.set(HEAD);
  assert.deepEqual(mp3File(plain, 57600), { start: 0, frameBytes: FRAME, frameS: FRAME_S, seconds: 100 * FRAME_S });
  const tagged = new Uint8Array(24000);
  tagged.set([0x49, 0x44, 0x33, 4, 0, 0, 0, 0, 0, 95]); // (an ID3 tag of 10 + 95 bytes)
  tagged.set(HEAD, 105);
  assert.equal(mp3File(tagged, 57600).start, 105);
  tagged.set([...'Info'].map(c => c.charCodeAt(0)), 105 + 4 + 32);
  assert.equal(mp3File(tagged, 57600).start, 105 + FRAME);
  plain[2] = 0xb0; // (44.1 kHz: frames of 626 and 627 bytes)
  assert.equal(mp3File(plain, 57600), null);
  assert.equal(mp3File(new Uint8Array(40000), 57600), null);
});

test('the radio\'s first song has frames of one size from its music to its last byte', () => {
  const bytes = readFileSync(new URL('../assets/radio/suno/all-i-want-is-tonight.mp3', import.meta.url));
  const { start, frameBytes, seconds } = mp3File(bytes, bytes.length);
  assert.deepEqual([start, frameBytes, (bytes.length - start) % frameBytes], [681, FRAME, 0]);
  near(seconds, 136.824, 1e-6);
  for (let at = start; at < bytes.length; at += frameBytes) assert.deepEqual([...bytes.subarray(at, at + 2)], HEAD.slice(0, 2));
});
