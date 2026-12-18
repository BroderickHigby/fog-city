// The taxi's soft drive sound (drive-sound.mjs): the pure mix. Silent at a standstill, rising in
// pitch and level with speed, louder pulling than coasting, and never loud.
import test from 'node:test';
import assert from 'node:assert/strict';
import { driveMix, ROOT_HZ, OCTAVE_MPS, TOP_MPS, TONE_PEAK, TYRE_PEAK, CHORD } from './drive-sound.mjs';
import { stepPowertrain, powertrainFor, ENGINES } from './car-sound.mjs';

test('a standing cab is silent', () => {
  const m = driveMix(0, 0);
  assert.equal(m.tone, 0);
  assert.equal(m.tyre, 0);
  assert.equal(driveMix(0, 1).tone, 0);
  assert.equal(driveMix(NaN, NaN).tone, 0);
});

test('pitch and level rise with speed', () => {
  let last = driveMix(0.5, 1);
  for (let v = 1; v <= 40; v += 1) {
    const m = driveMix(v, 1);
    assert(m.rootHz > last.rootHz, `pitch at ${v}`);
    assert(m.tone >= last.tone, `tone at ${v}`);
    assert(m.tyre >= last.tyre, `tyre at ${v}`);
    last = m;
  }
  assert.equal(driveMix(OCTAVE_MPS, 1).rootHz, ROOT_HZ * 2);
  // Above the top speed the pitch holds.
  assert.equal(driveMix(TOP_MPS + 20, 1).rootHz, driveMix(TOP_MPS, 1).rootHz);
});

test('pulling is louder than braking, braking louder than coasting; nothing passes its peak', () => {
  for (const v of [3, 10, 20, 35, 60]) {
    const pull = driveMix(v, 1), coast = driveMix(v, 0), brake = driveMix(v, -1);
    assert(pull.tone > brake.tone && brake.tone > coast.tone && coast.tone > 0);
    assert(pull.tone <= TONE_PEAK + 1e-12 && pull.tyre <= TYRE_PEAK + 1e-12);
  }
  assert(TONE_PEAK <= 0.2 && TYRE_PEAK <= 0.1, 'a quiet sound: well under the horn (0.34)');
});

test('the hum is a consonant chord and stays out of the harsh range', () => {
  assert.deepEqual(CHORD.map(([ratio]) => ratio).filter((r) => r !== 1 && Math.abs(r - 1) > 0.01), [1.5, 2]);
  const top = driveMix(TOP_MPS, 1);
  assert(top.rootHz * 2 < 1500, 'the highest partial stays under 1.5 kHz');
  assert(top.toneCutoff < 2000 && top.tyreCutoff < 800);
});

test('the taxi drives the electric powertrain, whose params carry speed and torque', () => {
  assert.equal(ENGINES.taxi[0], 'synth');
  assert.equal(powertrainFor(null, null), 'taxi');
  let state;
  for (let i = 0; i < 120; i++) state = stepPowertrain(state, 'taxi', 12, 1, 1 / 60, {});
  assert.equal(state.kind, 'electric');
  assert.equal(state.params.speed, 12);
  assert(state.params.torque > 0.5);
  assert(driveMix(state.params.speed, state.params.torque).tone > 0.03);
});
