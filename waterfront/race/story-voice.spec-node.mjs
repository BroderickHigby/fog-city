import test from 'node:test';
import assert from 'node:assert/strict';
import { createStory } from './story.js';
import { lineId } from '../voices/lines.mjs';

function setup({ recorded = true, search = '' } = {}) {
  const played = [], builtIn = [];
  const audio = { audible: () => true, voiceLine: (voice, text) => { played.push({ voice, id: lineId(text) }); return recorded; } };
  globalThis.location = { search };
  globalThis.speechSynthesis = { speaking: false, pending: false, getVoices: () => [{ name: 'Daniel', lang: 'en-GB', localService: true, default: true }], speak: (u) => builtIn.push(u), cancel() {} };
  globalThis.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; } };
  const story = createStory({ HZ: 60, audio: () => audio, muted: () => false });
  return { story, played, builtIn };
}
test.afterEach(() => { delete globalThis.location; delete globalThis.speechSynthesis; delete globalThis.SpeechSynthesisUtterance; });

test('Dax says a recorded line in his own voice, not the built-in voice', () => {
  const { story, played, builtIn } = setup();
  assert.equal(story.said('Dax', 'Thought so.', 10), true, 'heard: the screen need not say it too');
  assert.deepEqual(played, [{ voice: 'dax', id: lineId('Thought so.') }]);
  assert.equal(builtIn.length, 0);
  assert.deepEqual([story.info().voice.spoken, story.info().voice.last.source], [1, 'recording']);
});

test('the race Bay FM line uses the chosen host voice', () => {
  const { story, played } = setup();
  story.said('Bay FM', 'Bay FM traffic. A hot pink Spider wants a race. Honk if you dare.', 1);
  assert.equal(played[0].voice, 'bayfm-a');
});

test('a line with no recording is a caption only; the built-in voice reads it only with ?robotVoice=1', () => {
  const off = setup({ recorded: false });
  assert.equal(off.story.said('Dax', 'A brand new line.', 1), false, 'not heard: the caption shows it');
  assert.deepEqual([off.builtIn.length, off.story.info().voice.spoken, off.story.info().voice.last.source], [0, 0, 'caption']);
  const on = setup({ recorded: false, search: '?robotVoice=1' });
  on.story.said('Dax', 'A brand new line.', 1);
  assert.deepEqual([on.builtIn.length, on.story.info().voice.last.source], [1, 'built-in']);
});
