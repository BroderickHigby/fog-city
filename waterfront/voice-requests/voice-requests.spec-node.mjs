import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { canSend, clock, joined, requestServer } from './setup.mjs';
import { canRecord, startRecording } from './record.mjs';

const meta = 'https://fog-city-requests.example.workers.dev';
const hosted = { protocol: 'https:', hostname: 'fogcity.fun' }, local = { protocol: 'http:', hostname: '127.0.0.1' };

test('the hosted page has the button; the apps, a page with no server and ?requests=0 have none', () => {
  assert.equal(requestServer({ meta, location: hosted }), meta);
  assert.equal(requestServer({ meta: meta + '/', location: hosted }), meta);
  assert.equal(requestServer({ meta, location: hosted, app: true }), null);
  assert.equal(requestServer({ meta, location: { protocol: 'fogcity-game:', hostname: 'local' } }), null);
  assert.equal(requestServer({ meta: '', location: hosted }), null);
  assert.equal(requestServer({ meta: 'http://plain.example', location: hosted }), null);
  assert.equal(requestServer({ meta, location: hosted, search: '?requests=0' }), null);
  assert.equal(requestServer({ meta, location: hosted, search: '?requests=https://evil.example' }), meta, 'a link cannot name another server');
});

test('a page on this machine never reaches the hosted server', () => {
  assert.equal(requestServer({ meta, location: local }), null);
  assert.equal(requestServer({ meta, location: local, search: '?requests=1' }), 'http://127.0.0.1:8793');
  assert.equal(requestServer({ meta, location: local, search: '?requests=http://127.0.0.1:9000' }), 'http://127.0.0.1:9000');
  assert.equal(requestServer({ meta, location: local, search: '?requests=' + meta }), null);
});

test('words: a second recording goes after the first; a few letters are not a request', () => {
  assert.equal(joined('More fog.', ' And kites. '), 'More fog. And kites.');
  assert.equal(joined('', 'Kites'), 'Kites');
  assert.equal(joined('a'.repeat(599), 'bcd').length, 600);
  assert.ok(!canSend('fog 12345678'));
  assert.ok(canSend('More fog please'));
  assert.equal(clock(7400), '0:07');
  assert.equal(clock(99_000), '0:30');
});

/** A browser's microphone and recorder. */
function fake({ refuse = false, broken = false } = {}) {
  const track = { stopped: false, stop() { this.stopped = true; } };
  class MediaRecorder {
    static isTypeSupported = (t) => t === 'audio/mp4';
    state = 'inactive';
    constructor(stream, options) { if (broken) throw Error('no recorder'); Object.assign(this, options); }
    start() { this.state = 'recording'; }
    stop() { this.state = 'inactive'; this.ondataavailable({ data: new Blob(['sound']) }); this.onstop(); }
  }
  return { track, scope: { MediaRecorder, navigator: { mediaDevices: { getUserMedia: async () => { if (refuse) throw Object.assign(Error('no'), { name: 'NotAllowedError' }); return { getTracks: () => [track] }; } } } } };
}

test('the microphone closes when the recording stops, is dropped, runs out of time or cannot start', async () => {
  for (const [end, most, kept] of [['stop', 30_000, true], ['cancel', 30_000, false], [null, 10, true]]) {
    const { track, scope } = fake(), tape = await startRecording({ scope, most });
    assert.equal(track.stopped, false);
    if (end) tape[end]();
    const sound = await tape.done;
    assert.equal(track.stopped, true, String(end));
    assert.equal(Boolean(sound), kept);
    if (kept) assert.equal(sound.type, 'audio/mp4');
  }
  const bad = fake({ broken: true });
  await assert.rejects(startRecording({ scope: bad.scope }));
  assert.equal(bad.track.stopped, true);
  await assert.rejects(startRecording({ scope: fake({ refuse: true }).scope }), { name: 'NotAllowedError' });
  assert.equal(canRecord({}), false);
});

test('the first load has only the buttons: the panel and the recorder come on the first press', () => {
  const read = (f) => readFileSync(new URL(f, import.meta.url), 'utf8');
  assert.doesNotMatch(read('index.js'), /^import .*(?:panel|record)/m);
  assert.match(read('index.js'), /await import\('\.\/panel\.js'\)/);
  assert.ok(read('index.js').length < 7000);
});
