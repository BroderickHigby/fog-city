import test from 'node:test';
import assert from 'node:assert/strict';
import { createVoicePlayer } from './player.mjs';

test('a line that is stopped while it loads no longer counts as speaking', async (t) => {
  let send;
  t.mock.method(globalThis, 'fetch', () => new Promise((resolve) => { send = resolve; }));
  const player = createVoicePlayer({ state: 'running', decodeAudioData: async () => ({ duration: 1 }) }, {}, () => 'line.mp3');
  assert.equal(player.play('dax', 'Eat my dust!'), true);
  assert.equal(player.speaking(), true, 'on its way');
  player.stop();
  assert.equal(player.speaking(), false);
  send({ ok: true, arrayBuffer: async () => new ArrayBuffer(1) });
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(player.speaking(), false, 'the late file changes nothing');
  assert.equal(player.info().played, 0);
});
