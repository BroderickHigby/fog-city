// The car-radio tone on the Bay FM host (radio-tone.mjs): the numbers, the curve, the wiring.
import test from 'node:test';
import assert from 'node:assert/strict';
import { RADIO_TONE, saturationCurve, createRadioTone } from './radio-tone.mjs';

test('the band is a small speaker: no bass, no air, a presence peak inside it', () => {
  assert(RADIO_TONE.lowCutHz >= 200 && RADIO_TONE.lowCutHz <= 400);
  assert(RADIO_TONE.highCutHz >= 3000 && RADIO_TONE.highCutHz <= 5000);
  assert(RADIO_TONE.presenceHz > RADIO_TONE.lowCutHz && RADIO_TONE.presenceHz < RADIO_TONE.highCutHz);
  assert(RADIO_TONE.staticLevel > 0 && RADIO_TONE.staticLevel < 0.03, 'static is a breath, not a hiss');
});

test('the saturation curve is odd, monotonic and keeps full scale', () => {
  const c = saturationCurve(2.2, 257);
  assert(Math.abs(c[0] + 1) < 1e-6 && Math.abs(c[256] - 1) < 1e-6 && Math.abs(c[128]) < 1e-6);
  for (let i = 1; i < c.length; i++) assert(c[i] > c[i - 1]);
  assert(c[192] > 0.5, 'quiet parts are lifted');
});

test('a context without filters gets the plain path', () => {
  const out = {};
  const tone = createRadioTone({ createGain() {} }, out);
  assert.equal(tone.input, out);
  assert.equal(tone.plain, true);
  tone.onAir(true);
});

test('with filters the voice enters the chain and static follows on-air', () => {
  const made = [], param = () => ({ value: 0, sets: [], setTargetAtTime(v) { this.sets.push(v); } });
  const node = (kind) => { const n = { kind, to: [], connect(x) { n.to.push(x); return x; }, start() {}, frequency: param(), Q: param(), gain: param(), threshold: param(), ratio: param(), knee: param(), attack: param(), release: param() }; made.push(n); return n; };
  const ctx = { sampleRate: 8000, currentTime: 0, createBiquadFilter: () => node('filter'), createDynamicsCompressor: () => node('squash'), createGain: () => node('gain'), createWaveShaper: () => node('shaper'),
    createBuffer: (c, n) => ({ getChannelData: () => new Float32Array(n) }), createBufferSource: () => node('source') };
  const out = { kind: 'out' };
  const tone = createRadioTone(ctx, out);
  assert.equal(tone.plain, false);
  assert.equal(tone.input.kind, 'filter');
  // Walk from the input to the output: every stage is passed.
  const seen = []; let at = tone.input;
  while (at && at !== out) { seen.push(at.kind); at = at.to[0]; }
  assert.equal(at, out);
  assert.deepEqual(seen, ['filter', 'filter', 'filter', 'filter', 'filter', 'shaper', 'squash', 'gain']);
  const hiss = made.filter((n) => n.kind === 'gain').find((n) => n.to[0] === out && n !== made.find((m) => m.kind === 'gain'));
  tone.onAir(true); tone.onAir(false);
  assert.deepEqual(hiss.gain.sets, [RADIO_TONE.staticLevel, 0]);
});
