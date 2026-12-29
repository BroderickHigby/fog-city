import test from 'node:test';
import assert from 'node:assert/strict';
import { createNosSound } from './nos-sound.mjs';

/** A sound context that counts what is started and stopped. */
function fake() {
  const live = new Set(), param = () => new Proxy({ value: 0 }, { get: (o, k) => (k === 'value' ? o.value : () => {}), set: (o, k, v) => { o[k] = v; return true; } });
  const node = () => { const n = { connect: (to) => to, disconnect() {}, start() { live.add(n); }, stop() { n.stopped = true; } }; for (const k of ['gain', 'frequency', 'Q', 'pan', 'delayTime']) n[k] = param(); return n; };
  const ctx = { state: 'running', currentTime: 0, sampleRate: 8000, createBuffer: (_, n) => ({ getChannelData: () => new Float32Array(n) }) };
  for (const k of ['Gain', 'BiquadFilter', 'Oscillator', 'BufferSource', 'StereoPanner', 'WaveShaper', 'Delay']) ctx['create' + k] = node;
  return { ctx, live };
}
const idle = { firing: false, t: 0, fresh: false, bursts: 0, empties: 0 };

test('one press is one bang, the jet burns while the burst lasts, and the purge ends it', () => {
  const { ctx, live } = fake(), dips = [], nos = createNosSound({ ctx, bus: {}, onBang: (n) => dips.push(n) });
  nos.frame(idle);
  assert.equal(live.size, 0);
  for (let i = 0; i < 60; i++) nos.frame({ firing: true, t: i / 60, fresh: true, bursts: 1, empties: 0 });
  assert.deepEqual(nos.info(), { bangs: 1, surges: 0, purges: 0, burning: true });
  nos.frame({ firing: true, t: 0, fresh: false, bursts: 2, empties: 0 }); // (a queued second burst: no new push)
  nos.frame({ ...idle, bursts: 2 });
  assert.deepEqual(nos.info(), { bangs: 1, surges: 1, purges: 1, burning: false });
  assert.deepEqual(dips, [1, .5]);
  assert.ok([...live].every((n) => n.stopped), 'every source has an end');
});

test('an empty bottle makes no sound, and neither does a muted or paused game', () => {
  let on = true;
  const { ctx, live } = fake(), nos = createNosSound({ ctx, bus: {}, audible: () => on });
  nos.frame(idle);
  nos.frame({ ...idle, empties: 1 });
  nos.frame({ ...idle, empties: 1 });
  assert.equal(live.size, 0, 'no source starts for a press with no full bottle (issue 476, test 3)');
  on = false;
  const before = live.size;
  nos.frame({ firing: true, t: 0, fresh: true, bursts: 1, empties: 2 });
  assert.equal(live.size, before);
  on = true;
  nos.frame({ firing: true, t: .7, fresh: true, bursts: 1, empties: 2 });
  assert.equal(nos.info().bangs, 0, 'a burst that began unheard is not made up for');
  nos.frame(null);
  assert.equal(nos.info().burning, false);
});

test('after a pause the jet of a burst that was heard burns on, without a second bang', () => {
  const { ctx } = fake(), nos = createNosSound({ ctx, bus: {} }), burst = { firing: true, t: .2, fresh: true, bursts: 1, empties: 0 };
  nos.frame(idle); nos.frame(burst); nos.frame(null);
  assert.equal(nos.info().burning, false);
  nos.frame(burst);
  assert.deepEqual(nos.info(), { bangs: 1, surges: 0, purges: 0, burning: true });
});
