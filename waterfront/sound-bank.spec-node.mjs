import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import bank from './sound-bank.json' with { type: 'json' };
import { soundBank, rollingEffect, gridBeep } from './sound-bank.mjs';
import { KERB_CLIPS } from './contact-effects/kerb-sounds.mjs';
import { CRASH_CLIPS } from './contact-effects/crash-sounds.mjs';

test('the portable effects file is versioned, bounded and covers the material plans', async () => {
  const bytes = await readFile(new URL('../public/audio/' + bank.file, import.meta.url));
  const hash = createHash('sha256').update(bytes).digest('hex').slice(0, 10);
  assert.equal(bank.file, 'city-fx-' + hash + '.mp3');
  assert.ok(bytes.length < 500000);
  const files = await readFile(new URL('./public-assets.txt', import.meta.url), 'utf8');
  assert.ok(files.split('\n').includes('audio/' + bank.file));
  for (const id of [...KERB_CLIPS, ...CRASH_CLIPS, 'pickup', 'boost', 'pressure', 'slide', 'motor',
    'asphalt', 'landing', 'cone', 'splash', 'horn', 'bell', 'door-open', 'door-close', 'track',
    'cable', 'grid', 'spray', 'reward', 'finish', 'shift', 'step-1', 'step-2', 'step-3', 'step-4']) assert.ok(bank.clips[id], id);
  let end = 0;
  for (const [start, size] of Object.values(bank.clips)) {
    assert.ok(start > end && size > 0);
    end = start + size;
  }
  assert.ok(end <= bank.frames);
});

test('one decode per context, no delayed events, loop release and correct device rate', async t => {
  let starts = 0, stops = 0;
  const node = { connect: () => node, disconnect() {}, gain: { setTargetAtTime() {} },
    playbackRate: { setTargetAtTime() {} }, start() { starts++; }, stop() { stops++; } };
  const ctx = { state: 'running', currentTime: 1, createGain: () => node, createBufferSource: () => node,
    decodeAudioData: async () => ({ length: bank.frames / 2, sampleRate: 24000, getChannelData: () => new Float32Array(Math.ceil(bank.frames / 2)) }),
    createBuffer: (_, length) => ({ length, copyToChannel() {} }) };
  const fetch = t.mock.method(globalThis, 'fetch', async () => ({ok: true, arrayBuffer() { return new ArrayBuffer(1); }}));
  const motor = rollingEffect(ctx, node, 'motor');
  assert.equal(gridBeep(ctx, node, 3), false);
  assert.ok(await soundBank(ctx).ready);
  assert.equal(starts, 0);
  assert.equal(soundBank(ctx).clips.get('motor').length, bank.clips.motor[1] / 2);
  motor(0); motor(.1); motor(.25);
  assert.equal(starts, 1);
  motor(0); motor(0);
  assert.equal(stops, 1);
  assert.equal(fetch.mock.callCount(), 1);
  assert.ok(gridBeep(ctx, node, 'go'));
  assert.equal(gridBeep(ctx, node, 'move'), false);
});

test('a truncated bank leaves existing fallbacks in charge', async t => {
  t.mock.method(globalThis, 'fetch', async () => ({ok:true, arrayBuffer() {return new ArrayBuffer(1);}}));
  const ctx = { decodeAudioData: async () => ({ sampleRate: 48000, length: 500 }) };
  assert.equal(await soundBank(ctx).ready, false);
  assert.equal(soundBank(ctx).clips.size, 0);
  assert.equal(rollingEffect(ctx, {}, 'motor')(.3), false);
});
