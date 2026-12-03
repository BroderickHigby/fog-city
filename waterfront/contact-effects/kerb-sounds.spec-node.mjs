// Recorded kerb sounds: which clip each strike plays, the thresholds, and that the impact voices
// play them (a fake AudioContext: no sound in a test, only the calls are counted).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { KERB_CLIPS, KERB_SOUND, kerbPlan, underbodyLoop } from './kerb-sounds.mjs';
import { createImpactVoices } from './voices.js';

const clips = (plan) => plan?.layers.map((l) => l.clip) ?? null;
const curb = (level, sub = 'climb', gain = level) => ({ kind: 'curb', sub, level, gain, speed: level * 3.2 });

test('every clip is in the manifest as .ogg and .mp3, and on disk', () => {
  const manifest = JSON.parse(readFileSync(new URL('../../public/audio/manifest.json', import.meta.url), 'utf8'));
  for (const id of KERB_CLIPS) {
    const s = manifest.sounds[id];
    assert.ok(s, id);
    for (const f of [s.files.ogg, s.files.mp3]) assert.ok(statSync(new URL('../../public/' + f, import.meta.url)).size > 1000, f);
  }
  assert.equal(manifest.sounds['underbody-scrape'].loop, true);
});

test('a climb: a tap under 0.35, a strike over it, the suspension clunk from 0.7', () => {
  assert.deepEqual(clips(kerbPlan(curb(0.2))), ['kerb-tap']);
  assert.deepEqual(clips(kerbPlan(curb(KERB_SOUND.tap - 0.01))), ['kerb-tap']);
  assert.deepEqual(clips(kerbPlan(curb(KERB_SOUND.tap), 0)), ['kerb-climb-1']);
  assert.deepEqual(clips(kerbPlan(curb(0.5), 1)), ['kerb-climb-2'], 'the two climb variants alternate');
  assert.deepEqual(clips(kerbPlan(curb(KERB_SOUND.clunk), 0)), ['kerb-climb-1', 'kerb-clunk']);
  assert.deepEqual(clips(kerbPlan(curb(1), 0)), ['kerb-climb-1', 'kerb-clunk']);
});

test('a drop off a kerb lands; a hard one bottoms out; a landing plays the same recordings', () => {
  assert.deepEqual(clips(kerbPlan(curb(0.3, 'drop'))), ['kerb-drop']);
  assert.deepEqual(clips(kerbPlan(curb(0.9, 'drop'))), ['kerb-drop', 'kerb-clunk']);
  assert.deepEqual(clips(kerbPlan({ kind: 'landing', level: 0.4, gain: 0.4 })), ['kerb-drop']);
  assert.deepEqual(clips(kerbPlan({ kind: 'landing', level: 0.8, gain: 0.8 })), ['kerb-drop', 'kerb-clunk']);
});

test('loudness follows the impact and the distance; a harder strike plays lower', () => {
  const gains = [0.2, 0.4, 0.6, 0.8, 1].map((l) => kerbPlan(curb(l), 0).layers[0].gain);
  for (let i = 1; i < gains.length; i++) assert.ok(gains[i] > gains[i - 1], 'louder with the impact: ' + gains.map((g) => g.toFixed(2)));
  assert.ok(gains[0] >= KERB_SOUND.floor * 0.99 && gains[4] <= 1);
  const near = kerbPlan(curb(0.6, 'climb', 0.6), 0).layers[0].gain, far = kerbPlan(curb(0.6, 'climb', 0.15), 0).layers[0].gain;
  assert.ok(Math.abs(far / near - 0.25) < 1e-9, 'a quarter of the level at distance is a quarter of the gain');
  const soft = kerbPlan(curb(0.4), 0).layers[0].rate, hard = kerbPlan(curb(1), 0).layers[0].rate;
  assert.ok(hard < soft && hard > 0.85 && soft < 1.12, soft + ' ' + hard);
});

test('other impacts and silent events play no recording', () => {
  for (const kind of ['wall', 'post', 'vehicle', 'streetcar', 'cone', 'splash', 'knock']) assert.equal(kerbPlan({ kind, level: 1, gain: 1 }), null, kind);
  assert.equal(kerbPlan(curb(0.5, 'climb', 0)), null);
});

test('the underbody loop: only the floor on a kerb, from 0.6 m/s, louder and higher with the slide', () => {
  assert.equal(underbodyLoop(null), null);
  assert.equal(underbodyLoop({ key: 'fixed', material: 'concrete', speed: 5, pressure: 1 }), null, 'a wall scrape stays synthesised');
  assert.equal(underbodyLoop({ key: 'floor', speed: 0.5, pressure: 1 }), null);
  const slow = underbodyLoop({ key: 'floor', speed: 0.6, pressure: 0.5 }), fast = underbodyLoop({ key: 'floor', speed: 6, pressure: 0.5 });
  assert.ok(slow && fast && fast.gain > slow.gain && fast.rate > slow.rate);
  assert.ok(underbodyLoop({ key: 'floor', speed: 3, pressure: 1 }).gain > underbodyLoop({ key: 'floor', speed: 3, pressure: 0.25 }).gain, 'more weight, louder');
  assert.ok(underbodyLoop({ key: 'floor', speed: 3, pressure: 1, gain: 0.2 }).gain < underbodyLoop({ key: 'floor', speed: 3, pressure: 1, gain: 1 }).gain);
});

// A fake Web Audio context: every node accepts the calls voices.js makes; buffer sources are recorded.
function fakeContext() {
  const started = [];
  const param = (v = 0) => ({ value: v, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {}, setTargetAtTime() {}, cancelScheduledValues() {} });
  const node = (extra = {}) => ({ connect() {}, disconnect() {}, ...extra });
  const ctx = {
    sampleRate: 44100,
    currentTime: 0,
    createBuffer: (ch, n) => ({ duration: n / 44100, getChannelData: () => new Float32Array(n) }),
    createGain: () => node({ gain: param(1) }),
    createDynamicsCompressor: () => node({ threshold: param(), knee: param(), ratio: param(), attack: param(), release: param() }),
    createBiquadFilter: () => node({ type: '', frequency: param(), Q: param(), gain: param() }),
    createStereoPanner: () => node({ pan: param() }),
    createOscillator: () => node({ type: '', frequency: param(), start() {}, stop() {} }),
    createBufferSource: () => {
      const s = node({ buffer: null, loop: false, playbackRate: param(1), start(t, offset) { started.push({ buffer: s.buffer, loop: s.loop, t, offset }); }, stop() {} });
      return s;
    },
  };
  return { ctx, started };
}

test('the voices play the loaded clips for kerb strikes, and synthesise until they are loaded', () => {
  const { ctx, started } = fakeContext();
  const samples = new Map();
  const v = createImpactVoices(ctx, {}, { samples });
  v.hit(curb(0.8), 0);
  assert.equal(v.info().recorded.synthOnly, 1, 'no clips yet: the synthesised kerb sound alone');
  for (const id of KERB_CLIPS) samples.set(id, { id, duration: id === 'underbody-scrape' ? 2.7 : 0.5 });
  v.hit(curb(0.8), 0.5);
  v.hit(curb(0.2), 1.0);
  v.hit(curb(0.5, 'drop'), 1.5);
  v.hit({ kind: 'wall', level: 0.8, gain: 0.8, speed: 8 }, 2);
  const played = v.info().recorded.played;
  assert.deepEqual(played, { 'kerb-climb-2': 1, 'kerb-clunk': 1, 'kerb-tap': 1, 'kerb-drop': 1 });
  assert.equal(started.filter((s) => s.buffer?.id).length, 4, 'four recorded sources started; the wall stays synthesised');
});

test('the floor scrape plays the recorded loop and stops it when the slide ends; a wall scrape does not', () => {
  const { ctx, started } = fakeContext();
  const samples = new Map([['underbody-scrape', { id: 'underbody-scrape', duration: 2.7 }]]);
  const v = createImpactVoices(ctx, {}, { samples });
  v.scrape({ key: 'floor', material: 'concrete', speed: 2, pressure: 0.6, gain: 1, pan: 0 }, 0);
  v.scrape({ key: 'floor', material: 'concrete', speed: 2.5, pressure: 0.6, gain: 1, pan: 0 }, 0.02);
  assert.equal(v.info().scraping, 'underbody');
  assert.equal(v.info().recorded.loops, 1, 'one loop for one slide');
  assert.equal(started.filter((s) => s.buffer?.id === 'underbody-scrape' && s.loop).length, 1);
  v.scrape(null, 0.1);
  assert.equal(v.info().scraping, null);
  v.scrape({ key: 'fixed', material: 'concrete', speed: 6, pressure: 0.6, gain: 1, pan: 0 }, 0.2);
  assert.equal(v.info().scraping, 'concrete', 'a wall scrape keeps the synthesised grind');
  assert.equal(v.info().recorded.loops, 1);
});

test('the game credits name every recording the clips are cut from', async () => {
  const { allCreditEntries } = await import('../credits/credits-data.mjs');
  const urls = allCreditEntries().map((e) => e.url);
  for (const id of ['445781', '848307', '446135', '674024']) assert.ok(urls.some((u) => u?.includes('/sounds/' + id + '/')), id);
  const by = allCreditEntries().find((e) => e.url?.includes('/446135/'));
  assert.equal(by.licence, 'CC BY 4.0');
});
