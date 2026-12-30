// node --test waterfront/voices/switch.spec-node.mjs
// One switch for every spoken line (issue 700).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { VOICES_KEY, voicesOn, setVoicesOn, onVoicesChange, voicesLabel } from './switch.mjs';
import { createVoicePlayer } from './player.mjs';
import { createStreetReactions } from '../contact-effects/street-reactions.mjs';

const memory = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)) }; };

test('on at first, remembered when turned off and on', () => {
  const s = memory();
  assert.equal(voicesOn(s), true);
  setVoicesOn(false, s);
  assert.equal(s.getItem(VOICES_KEY), 'off');
  assert.equal(voicesOn(s), false);
  setVoicesOn(true, s);
  assert.equal(voicesOn(s), true);
  assert.equal(voicesLabel(true), 'Voices on');
  assert.equal(voicesLabel(false), 'Voices off');
});

test('listeners hear each change', () => {
  const heard = [];
  const off = onVoicesChange((on) => heard.push(on));
  setVoicesOn(false, memory()); setVoicesOn(true, memory());
  off();
  setVoicesOn(false, memory());
  assert.deepEqual(heard, [false, true]);
});

// (node has no localStorage: the game's own switch is the page's, kept in memory for this run)
test('with the voices off the voice player says nothing and the caller gets false, so it writes the words', () => {
  const ctx = { currentTime: 0, state: 'running' };
  const player = createVoicePlayer(ctx, {}, () => 'line.mp3');
  setVoicesOn(false);
  try {
    assert.equal(voicesOn(), false);
    assert.equal(player.play('dax', 'Catch me if you can'), false);
    assert.equal(player.info().last.state, 'caption');
  } finally { setVoicesOn(true); }
});

test('with the voices off nobody in the street shouts', () => {
  const said = [];
  const voices = { speaking: () => false, play: (v, t) => { said.push(t); return true; }, stop() {} };
  const budget = { may: () => true, spoke() {} };
  const r = createStreetReactions(null, null, budget, { voices });
  const person = { x: 2, z: 0, dodges: 0, dodge: true };
  r.update({ x: 0, z: 0, speed: 10 }, [person], 0, true, true);
  person.dodges = 1;
  setVoicesOn(false);
  try { r.update({ x: 0, z: 0, speed: 10 }, [person], 20, true, true); } finally { setVoicesOn(true); }
  assert.deepEqual(said, []);
  person.dodges = 2;
  r.update({ x: 0, z: 0, speed: 10 }, [person], 40, true, true);
  assert.equal(said.length, 1);
});

test('the switch is in the menu beside the sound, and every speaker asks it', () => {
  const page = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.match(page, /id="mute"[^\n]*\n\s*<button id="voices" aria-pressed="true"[^>]*>Voices on<\/button>/);
  for (const file of ['../radio.js', '../robot-uprising/call-voice.js', '../street-voices/overheard.mjs', './robot.mjs', './player.mjs', '../contact-effects/street-reactions.mjs'])
    assert.match(readFileSync(new URL(file, import.meta.url), 'utf8'), /voicesOn\(\)/, file);
});
