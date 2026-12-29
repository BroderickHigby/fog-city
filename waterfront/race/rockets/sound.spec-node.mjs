// The rocket's sounds with a stand-in for the browser's sound engine: what they start, and that stop() ends all of it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRocketSound } from './sound.mjs';

function engine() {
  const started = [], param = () => ({ value: 0, setValueAtTime() {}, exponentialRampToValueAtTime() {} });
  const node = (more = {}) => ({ connect: (to) => to, ...more });
  const source = (kind) => () => { const n = node({ kind, frequency: param(), playbackRate: param(), ends: [], start() { started.push(n); }, stop(at = 0) { n.ends.push(at); } }); return n; };
  return { started, state: 'running', sampleRate: 100, currentTime: 5, destination: node(), createBuffer: (_, n) => ({ getChannelData: () => new Float32Array(n) }),
    createBufferSource: source('noise'), createOscillator: source('thump'), createBiquadFilter: () => node({ type: '', Q: param(), frequency: param() }), createGain: () => node({ gain: param() }) };
}
const stopped = (list) => list.map((n) => [n.kind, n.ends.at(-1) === 0]);

test('stop() ends the whole boom, its deep thump too: a game that is paused plays no rest of it when it goes on', () => {
  const ctx = engine(), sound = createRocketSound({ ctx });
  sound.boom(); sound.crack();
  assert.deepEqual(stopped(ctx.started), [['noise', false], ['noise', false], ['thump', false], ['noise', false], ['thump', false]], 'each ends by itself');
  sound.stop();
  assert.ok(stopped(ctx.started).every(([, now]) => now), JSON.stringify(stopped(ctx.started)));
});

test('what has ended by itself is not stopped again', () => {
  const ctx = engine(), sound = createRocketSound({ ctx });
  sound.boom();
  for (const n of ctx.started) n.onended();
  sound.stop();
  assert.ok(stopped(ctx.started).every(([, now]) => !now));
});

test('nothing sounds while the engine is off or the game is silent', () => {
  const ctx = engine(), quiet = createRocketSound({ ctx, audible: () => false });
  quiet.boom(); quiet.launch(); quiet.crack(); quiet.pop();
  ctx.state = 'suspended';
  createRocketSound({ ctx }).boom();
  assert.equal(ctx.started.length, 0);
});
