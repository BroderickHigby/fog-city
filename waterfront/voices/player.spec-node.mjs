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

/** A sound context that writes down when each source starts; `files` counts what was fetched. */
function stage(t) {
  const files = [], starts = [];
  t.mock.method(globalThis, 'fetch', async (url) => { files.push(url); return { ok: true, arrayBuffer: async () => new ArrayBuffer(1) }; });
  const node = () => ({ gain: { value: 1, setTargetAtTime() {} }, connect() {}, disconnect() {} });
  const ctx = { state: 'running', currentTime: 10, decodeAudioData: async () => ({ duration: 1 }), createGain: node, createBufferSource: () => ({ ...node(), start: (at) => starts.push(at), stop() {} }) };
  return { files, starts, ctx, player: createVoicePlayer(ctx, {}, (voice, id) => (id.startsWith('nobody') ? null : voice + '/' + id)), settle: () => new Promise((resolve) => setTimeout(resolve, 0)) };
}

test('lines made ready are fetched once, and said later without a second fetch', async (t) => {
  const { files, starts, player, settle } = stage(t);
  player.ready('rider-1', ['Watch it, dear!', 'No tip for you!', 'Nobody recorded this.']);
  player.ready('rider-1', ['Watch it, dear!']);
  assert.equal(files.length, 2, 'one fetch for each recording');
  assert.equal(player.speaking(), false, 'nobody speaks yet');
  assert.equal(player.info().missing, 0, 'and nothing counts as a line without a recording');
  await settle();
  assert.equal(player.play('rider-1', 'Watch it, dear!'), true);
  await settle();
  assert.equal(files.length, 2); assert.equal(starts.length, 1);
});

test('a line that waits a moment starts that much later; a slow file makes it no later than that', async (t) => {
  const { ctx, starts, player, settle } = stage(t);
  player.play('rider-1', 'Watch it, dear!', { after: .25 });
  await settle();
  assert.deepEqual(starts, [10.25]);
  player.play('rider-1', 'No tip for you!', { after: .25 });
  ctx.currentTime = 11; // (the file took a second: its time has passed, and a source that starts in the past starts at once)
  await settle();
  assert.deepEqual(starts, [10.25, 10.25]);
});

test('a recording that could not be fetched is asked for again the next time', async (t) => {
  const { files, starts, player, settle } = stage(t);
  globalThis.fetch.mock.mockImplementationOnce(async (url) => { files.push(url); return { ok: false }; });
  player.ready('rider-1', ['Watch it, dear!']);
  await settle(); await settle();
  assert.equal(player.play('rider-1', 'Watch it, dear!'), true);
  await settle();
  assert.equal(files.length, 2); assert.equal(starts.length, 1);
});
