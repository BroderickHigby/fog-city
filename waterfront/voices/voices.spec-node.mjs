import test from 'node:test';
import assert from 'node:assert/strict';
import { gameLines, lineId, normalText, voiceFor } from './lines.mjs';
import { createVoicePlayer } from './player.mjs';
import { robotVoiceOn, builtInSpeaker } from './robot.mjs';
import { LINES } from '../race/state.mjs';
import { allLines } from '../race/dax-lines.mjs';
import { CONTACT_LINES } from '../race/contact-lines.mjs';
import { STREET_LINES } from '../contact-effects/street-reactions.mjs';
import { createRadioHost } from '../radio-host.mjs';
import { createCityGuide } from '../bay-fm/city-guide.mjs';

test('a line id is stable, ignores curly quotes and spacing, and differs for other text', () => {
  assert.equal(lineId('Hey! I’m walking here!'), lineId("Hey!  I'm walking here!"));
  assert.equal(normalText(' A  “b” '), 'a "b"');
  assert.match(lineId('Hold my oat milk.'), /^hold-my-oat-milk-[0-9a-f]{8}$/);
  assert.notEqual(lineId('Thought so.'), lineId('Thought so!'));
});

test('the inventory holds every spoken race and street line once, with its voices', () => {
  const lines = gameLines();
  const dax = new Set(lines.filter(l => l.speaker === 'Dax').map(l => l.id));
  const texts = [
    ...Object.entries(LINES).filter(([k]) => k !== 'narrator').flatMap(([, v]) => v),
    ...allLines().map(l => l.text),
    ...Object.values(CONTACT_LINES).filter(Array.isArray).flat(),
  ];
  for (const t of texts) assert.ok(dax.has(lineId(t)), t);
  assert.equal(dax.size, new Set(texts.map(lineId)).size);
  assert.deepEqual(lines.find(l => l.speaker === 'Bay FM').voices, ['bayfm-a', 'bayfm-b']);
  const street = lines.filter(l => l.speaker === 'Walker');
  assert.equal(street.length, STREET_LINES.length);
  for (const l of street) assert.deepEqual(l.voices, ['street-1', 'street-2', 'street-3']);
  const keys = lines.map(l => l.speaker + l.id);
  assert.equal(new Set(keys).size, keys.length);
  assert.equal(voiceFor('Dax'), 'dax');
  assert.equal(voiceFor('Bay FM', { host: 'b' }), 'bayfm-b');
  assert.equal(voiceFor('Walker', { turn: 4 }), 'street-2');
});

function fakeAudio() {
  const sources = [];
  const ctx = { state: 'running', decodeAudioData: async () => ({ duration: 1.5 }),
    createGain: () => ({ gain: { value: 0 }, connect() {}, disconnect() {} }),
    createBufferSource: () => { const s = { connect() {}, disconnect() {}, start() { s.started = true; }, stop() { s.stopped = true; } }; sources.push(s); return s; } };
  return { ctx, sources };
}
const flush = () => new Promise(r => setImmediate(r));

test('the voice player plays a recorded line, stops the one on air, and gives no sound for an unrecorded line', async t => {
  t.mock.method(globalThis, 'fetch', async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(0) }));
  const { ctx, sources } = fakeAudio();
  const recorded = new Set(['dax/' + lineId('Hold my oat milk.'), 'dax/' + lineId('Deploying capital.')]);
  const player = createVoicePlayer(ctx, {}, (v, id) => recorded.has(v + '/' + id) ? `/${v}/${id}.mp3` : null);
  assert.equal(player.play('dax', 'Hold my oat milk.'), true);
  await flush();
  assert.equal(sources.length, 1); assert.ok(sources[0].started);
  assert.equal(player.info().last.state, 'playing');
  assert.equal(player.play('dax', 'Deploying capital.'), true);
  assert.ok(sources[0].stopped, 'the earlier line stops');
  await flush();
  assert.equal(player.play('dax', 'A line nobody recorded.'), false);
  assert.equal(sources.length, 2);
  assert.deepEqual([player.info().played, player.info().missing, player.info().last.state], [2, 1, 'caption']);
});

test('words with no recording leave the line on air alone: it still counts as speaking, while it loads too', async t => {
  t.mock.method(globalThis, 'fetch', async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(0) }));
  const player = createVoicePlayer(fakeAudio().ctx, {}, (v) => (v === 'dax' ? '/line.mp3' : null));
  player.play('dax', 'Hold my oat milk.');
  const line = player.info().air;
  player.play('street-1', 'Hey!');
  assert.equal(player.speaking(), true);
  assert.equal(player.info().air, line);
  await flush();
  assert.equal(line.state, 'playing');
  assert.equal(player.info().last.state, 'caption');
});

test('the built-in robot voice is on only with ?robotVoice=1', () => {
  assert.equal(robotVoiceOn(''), false);
  assert.equal(robotVoiceOn('?robotVoice=0'), false);
  assert.equal(robotVoiceOn('?world=sf&robotVoice=1'), true);
  const speak = () => ({ cancel() {} });
  assert.equal(builtInSpeaker(speak, '?robotVoice=1'), speak);
  assert.equal(builtInSpeaker(speak, '')('a', 'text', {}), null);
});

test('Bay FM: a line with no recording is a caption, and the radio never reaches a built-in voice without ?robotVoice=1', async () => {
  let spoken = 0;
  const speak = builtInSpeaker(() => { spoken++; return { cancel() {}, voiceName: 'Robot' }; }, '');
  const captions = [];
  const context = { state: 'running', currentTime: 2, createGain: () => ({ gain: { value: 0 }, connect() {} }) };
  const guide = createCityGuide({ places: [{ id: 'plane', place: 'The plane', x: 0, z: 0, radius: 100, text: 'One two three four five.' }], general: [] });
  const host = createRadioHost(context, {}, { gain: { setTargetAtTime() {} } }, () => ({ currentTime: 12, duration: 120, paused: false }), guide, () => true,
    { clipUrl: () => null, speak, onLine: l => captions.push(l) });
  host.update({ x: 0, z: 0, driving: true, weather: 'clear' });
  await flush();
  assert.equal(spoken, 0);
  assert.deepEqual([host.status().speaking, host.status().lastSource, captions.at(-1).voiced], ['plane', 'caption', false]);
});
