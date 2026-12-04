// Recorded crash sounds: which clip each hit plays, the thresholds, and that the impact voices play
// them (a fake AudioContext: no sound in a test, only the calls are counted).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync, existsSync } from 'node:fs';
import { CRASH_CLIPS, CRASH_SOUND, crashPlan } from './crash-sounds.mjs';
import { kerbPlan } from './kerb-sounds.mjs';
import { createImpactVoices } from './voices.js';

const clips = (plan) => plan?.layers.map((l) => l.clip) ?? null;
const hit = (kind, level, speed = level * 14, gain = level) => ({ kind, level, gain, speed });

test('every clip is in the manifest as .ogg and .mp3, on disk, in the release inventory and credited', () => {
  const manifest = JSON.parse(readFileSync(new URL('../../public/audio/manifest.json', import.meta.url), 'utf8'));
  const inventory = readFileSync(new URL('../public-assets.txt', import.meta.url), 'utf8').split('\n');
  for (const id of CRASH_CLIPS) {
    const s = manifest.sounds[id];
    assert.ok(s, id);
    for (const f of [s.files.ogg, s.files.mp3]) assert.ok(statSync(new URL('../../public/' + f, import.meta.url)).size > 1000, f);
    assert.ok(inventory.includes(`audio/${id}.mp3`), `${id} ships`);
    // Each recording named in the clip's use is in the sources folder.
    for (const [, ids] of s.use.matchAll(/Freesound ([\d, ]+)/g))
      for (const n of ids.split(',').map((v) => v.trim()).filter(Boolean))
        assert.ok(existsSync(new URL(`../../scripts/audio/crash-sources/${n}.mp3`, import.meta.url)), `source ${n}`);
  }
});

test('a car hit: a bump when light, a crunch in the middle, the full crash when hard', () => {
  assert.deepEqual(clips(crashPlan(hit('vehicle', 0.1), 0)), ['crash-bump-1']);
  assert.deepEqual(clips(crashPlan(hit('vehicle', 0.1), 1)), ['crash-bump-2'], 'the variants alternate');
  assert.deepEqual(clips(crashPlan(hit('vehicle', CRASH_SOUND.crunch), 0)), ['crash-crunch-1']);
  assert.deepEqual(clips(crashPlan(hit('vehicle', 0.5, 5), 1)), ['crash-crunch-2']);
  assert.deepEqual(clips(crashPlan(hit('vehicle', CRASH_SOUND.heavy, 4), 0)), ['crash-heavy', 'crash-crunch-1']);
});

test('glass breaks only on a hard, fast hit on a car', () => {
  assert.ok(clips(crashPlan(hit('vehicle', 0.9, 12))).includes('crash-glass'));
  assert.ok(!clips(crashPlan(hit('vehicle', 0.9, 5))).includes('crash-glass'), 'too slow');
  assert.ok(!clips(crashPlan(hit('vehicle', 0.4, 12))).includes('crash-glass'), 'too light');
  assert.ok(!clips(crashPlan(hit('wall', 1, 14))).includes('crash-glass'), 'a wall has no glass');
});

test('walls, streetcars and posts use the same recordings, pitched for what is struck', () => {
  const car = crashPlan(hit('vehicle', 0.5, 5)), wall = crashPlan(hit('wall', 0.5, 5)), tram = crashPlan(hit('streetcar', 0.5, 5));
  assert.deepEqual(clips(wall), clips(car));
  assert(wall.layers[0].rate < car.layers[0].rate && tram.layers[0].rate < wall.layers[0].rate);
  assert.deepEqual(clips(crashPlan(hit('post', 1, 14))), ['crash-bump-1'], 'a pole stays a knock');
  assert(crashPlan(hit('post', 0.5)).layers[0].rate > car.layers[0].rate);
  // The synthesised recipe is a small share under a car hit: the recording is the sound.
  assert(car.synth <= 0.2);
});

test('loudness grows with the hit and keeps the share lost to distance; other kinds have no plan', () => {
  let last = 0;
  for (const level of [0.05, 0.2, 0.31, 0.33, 0.6, 0.71, 0.73, 1]) {
    const g = crashPlan(hit('vehicle', level, 3)).layers[0].gain;
    assert(g > last, `gain at ${level}`);
    last = g;
  }
  assert(last <= 1);
  const near = crashPlan(hit('vehicle', 0.6, 5, 0.6)).layers[0].gain, far = crashPlan(hit('vehicle', 0.6, 5, 0.3)).layers[0].gain;
  assert(Math.abs(far / near - 0.5) < 1e-9);
  for (const kind of ['curb', 'landing', 'cone', 'splash']) assert.equal(crashPlan(hit(kind, 0.5)), null);
  assert.equal(crashPlan(hit('vehicle', 0)), null);
  assert.equal(crashPlan(null), null);
  // Kerbs keep their own plan.
  assert.ok(kerbPlan({ kind: 'curb', sub: 'climb', level: 0.5, gain: 0.5 }));
});

// A fake context: counts buffer sources (recordings) and oscillators (the synthesised recipe).
function fakeContext() {
  const made = { buffers: [], oscillators: 0 };
  const param = () => ({ value: 0, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {}, setTargetAtTime() {}, cancelScheduledValues() {} });
  const node = (extra = {}) => ({ connect(n) { return n; }, disconnect() {}, ...extra });
  const ctx = {
    sampleRate: 44100, currentTime: 0, state: 'running',
    createBuffer: (c, n) => ({ duration: n / 44100, length: n, getChannelData: () => new Float32Array(n) }),
    createGain: () => node({ gain: param() }),
    createBiquadFilter: () => node({ frequency: param(), Q: param(), gain: param(), detune: param(), type: '' }),
    createStereoPanner: () => node({ pan: param() }),
    createDynamicsCompressor: () => node({ threshold: param(), knee: param(), ratio: param(), attack: param(), release: param() }),
    createOscillator: () => { made.oscillators++; return node({ frequency: param(), type: '', start() {}, stop() {} }); },
    createBufferSource: () => { const s = node({ playbackRate: param(), buffer: null, loop: false, start() { made.buffers.push(s.buffer); }, stop() {} }); return s; },
  };
  return { ctx, made };
}

test('the impact voices play the recording when it is loaded, and the synthesised crash until then', () => {
  const { ctx, made } = fakeContext();
  const samples = new Map();
  const voices = createImpactVoices(ctx, node(), { samples });
  function node() { return { connect() {}, disconnect() {} }; }
  voices.hit(hit('vehicle', 0.5, 6), 0);
  assert.equal(voices.info().recorded.synthOnly, 1);
  for (const id of CRASH_CLIPS) samples.set(id, { duration: 0.6, id });
  made.buffers.length = 0;
  voices.hit(hit('vehicle', 0.5, 6), 0);
  assert.ok(made.buffers.some((b) => b?.id?.startsWith('crash-crunch-')), 'the crunch recording played');
  const played = voices.info().recorded.played;
  assert.equal((played['crash-crunch-1'] ?? 0) + (played['crash-crunch-2'] ?? 0), 1);
});
