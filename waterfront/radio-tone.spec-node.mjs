// The car-radio tone on the Bay FM host (radio-tone.mjs): the numbers, the curve, the wiring.
import test from 'node:test';
import assert from 'node:assert/strict';
import { RADIO_TONE, saturationCurve, createRadioTone } from './radio-tone.mjs';

test('the band is a car speaker, lightly: a presence peak inside it and no static', () => {
  assert(RADIO_TONE.lowCutHz >= 120 && RADIO_TONE.lowCutHz <= 260);
  assert(RADIO_TONE.highCutHz >= 3500 && RADIO_TONE.highCutHz <= 6000);
  assert(RADIO_TONE.presenceDb <= 3 && RADIO_TONE.drive <= 1.5 && RADIO_TONE.ratio <= 4, 'a light touch');
  assert(RADIO_TONE.presenceHz > RADIO_TONE.lowCutHz && RADIO_TONE.presenceHz < RADIO_TONE.highCutHz);
  assert.equal(RADIO_TONE.staticLevel, 0, 'the owner found the static overwhelming');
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

test('with filters the voice enters the chain; static, when asked for, follows on-air', () => {
  const made = [], param = () => ({ value: 0, sets: [], setTargetAtTime(v) { this.sets.push(v); } });
  const node = (kind) => { const n = { kind, to: [], connect(x) { n.to.push(x); return x; }, start() {}, frequency: param(), Q: param(), gain: param(), threshold: param(), ratio: param(), knee: param(), attack: param(), release: param() }; made.push(n); return n; };
  const ctx = { sampleRate: 8000, currentTime: 0, createBiquadFilter: () => node('filter'), createDynamicsCompressor: () => node('squash'), createGain: () => node('gain'), createWaveShaper: () => node('shaper'),
    createBuffer: (c, n) => ({ getChannelData: () => new Float32Array(n) }), createBufferSource: () => node('source') };
  const out = { kind: 'out' };
  const tone = createRadioTone(ctx, out, { ...RADIO_TONE, staticLevel: 0.01 });
  assert.equal(tone.plain, false);
  assert.equal(tone.input.kind, 'filter');
  // Walk from the input to the output: every stage is passed.
  const seen = []; let at = tone.input;
  while (at && at !== out) { seen.push(at.kind); at = at.to[0]; }
  assert.equal(at, out);
  assert.deepEqual(seen, ['filter', 'filter', 'filter', 'filter', 'filter', 'shaper', 'squash', 'gain']);
  const hiss = made.filter((n) => n.kind === 'gain').find((n) => n.to[0] === out && n !== made.find((m) => m.kind === 'gain'));
  tone.onAir(true); tone.onAir(false);
  assert.deepEqual(hiss.gain.sets, [0.01, 0]);
  // The shipped tone has no static: no noise source is built at all.
  made.length = 0;
  createRadioTone(ctx, out);
  assert.equal(made.filter((n) => n.kind === 'source').length, 0);
});
