import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createVoiceBudget, VOICE_GAP_SECONDS } from './voice-budget.mjs';
import { createRadioHost } from './radio-host.mjs';
import { createCityGuide } from './bay-fm/city-guide.mjs';
import { createStreetReactions } from './contact-effects/street-reactions.mjs';

test('one spoken line per 90 seconds, never two in a row from one group, none on foot', () => {
  let now = 0;
  const budget = createVoiceBudget({ clock: () => now });
  assert.equal(VOICE_GAP_SECONDS, 90);
  assert.ok(budget.may('station'));
  budget.spoke('station');
  now = 89; assert.ok(!budget.may('art'), 'inside the gap');
  now = 90; assert.ok(budget.may('art'));
  assert.ok(!budget.may('station'), 'same group as the last line');
  budget.spoke('art');
  now = 400; assert.ok(budget.may('station'));
  budget.setOnFoot(true);
  assert.ok(!budget.may('station') && !budget.may('street'), 'no voice on foot');
  budget.setOnFoot(false);
  assert.ok(budget.may('street'));
  budget.spoke('place');
  now = 500; assert.ok(budget.may('place'), 'a place fact may follow a place fact (each place plays once)');
});

function hostFixture(t, budget, { musicOn = () => true, paused = false } = {}) {
  const places = [{ id: 'plane', place: 'The plane', x: 0, z: 0, radius: 100, text: 'A plane.' },
    { id: 'boat', place: 'The boat', x: 0, z: 0, radius: 100, text: 'A boat.' }];
  const general = [{ id: 'ident', when: 'any', text: 'Bay FM.' }, { id: 'forecast', when: 'any', text: 'Fog later.' }];
  const sources = [], gainCalls = [];
  const context = { state: 'running', currentTime: 2,
    createGain: () => ({ gain: { value: 0, setTargetAtTime(v) { gainCalls.push(['target', v]); }, setValueAtTime(v) { gainCalls.push(['set', v]); }, cancelScheduledValues() {} }, connect() {} }),
    decodeAudioData: async () => ({ duration: 3 }),
    createBufferSource: () => { const s = { connect() {}, disconnect() {}, start() {}, stop(at) { this.stoppedAt = at ?? 'now'; } }; sources.push(s); return s; } };
  t.mock.method(globalThis, 'fetch', async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(0) }));
  const player = { currentTime: 12, duration: 600, paused };
  const guide = createCityGuide({ places, general });
  const host = createRadioHost(context, {}, { gain: { setTargetAtTime() {} } }, () => player, guide, () => !budget.onFoot,
    { clipUrl: (who, id) => who + '/' + id, budget, musicOn });
  return { context, host, sources, gainCalls };
}
const flush = () => new Promise((r) => setImmediate(r));
const driving = { x: 0, z: 0, driving: true, weather: 'clear' };

test('Bay FM host leaves a long quiet between lines; place facts may follow each other, station chatter may not', async (t) => {
  let clock = 0;
  const budget = createVoiceBudget({ clock: () => clock });
  const f = hostFixture(t, budget);
  const at = async (s) => { f.context.currentTime = s; clock = s; f.host.update(driving); await flush(); f.sources.at(-1)?.onended?.(); };
  await at(2);
  assert.equal(f.host.status().spokenCount, 1);
  assert.equal(f.host.status().lastBreak, 'plane');
  await at(60); assert.equal(f.host.status().spokenCount, 1, 'second place fact blocked inside the quiet');
  await at(125); assert.equal(f.host.status().spokenCount, 2);
  assert.equal(f.host.status().lastBreak, 'boat', 'a second place fact after the gap');
  await at(370); assert.equal(f.host.status().lastBreak, 'ident');
  await at(620); assert.equal(f.host.status().spokenCount, 3, 'two station lines never play in a row');
  assert.equal(budget.info().lastGroup, 'station');
});

test('a host line fades out when the player leaves the car, and nothing starts on foot', async (t) => {
  let clock = 0;
  const budget = createVoiceBudget({ clock: () => clock });
  const f = hostFixture(t, budget);
  f.host.update(driving); await flush();
  assert.equal(f.host.status().speaking, 'plane');
  budget.setOnFoot(true);
  f.host.cancel(true);
  assert.equal(f.host.status().speaking, null);
  assert.equal(f.sources.at(-1).stoppedAt, 2 + 0.6, 'stopped after the fade, not cut');
  assert.deepEqual(f.gainCalls.at(-2), ['target', 0]);
  clock = 500; f.context.currentTime = 500;
  f.host.update(driving); await flush();
  assert.equal(f.host.status().spokenCount, 1, 'no line on foot');
});

test('with Bay FM music off the host still tells the place fact while driving, and not on foot', async (t) => {
  let clock = 0;
  const budget = createVoiceBudget({ clock: () => clock });
  const f = hostFixture(t, budget, { musicOn: () => false, paused: true });
  f.host.update({ ...driving, driving: false }); await flush();
  assert.equal(f.host.status().spokenCount, 0, 'on foot: nothing');
  clock = 3; f.context.currentTime = 3;
  f.host.update(driving); await flush();
  assert.equal(f.host.status().speaking, 'plane', 'driving with the music off: the fact plays');
});

test('street shouts share the budget', () => {
  let clock = 0;
  const budget = createVoiceBudget({ clock: () => clock });
  budget.spoke('station');
  const said = [];
  const speech = { speaking: false, pending: false, getVoices: () => [{ localService: true, lang: 'en-US' }], speak: (u) => said.push(u.text), cancel() {} };
  function Utterance(text) { this.text = text; }
  const reactions = createStreetReactions(speech, Utterance, budget, { robot: true });
  const person = { x: 2, z: 0, dodges: 0, dodge: true };
  const car = { x: 0, z: 0, speed: 8 };
  reactions.update(car, [person], 10, true, true);
  person.dodges = 1; reactions.update(car, [person], 11, true, true);
  assert.equal(said.length, 0, 'inside 90 s of the host line');
  clock = 95; person.dodges = 2; reactions.update(car, [person], 120, true, true);
  assert.equal(said.length, 1);
  assert.equal(budget.info().lastGroup, 'street');
});
