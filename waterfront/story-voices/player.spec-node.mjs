import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, existsSync, readFileSync } from 'node:fs';
import { createStoryVoices, SPEAKERS } from './player.mjs';
import { lineId } from '../voices/lines.mjs';

const LINES = [{ id: 'a', speaker: 'dax', text: 'Hey, cabbie!' }, { id: 'b', speaker: 'bayfm', text: 'Step on it!' }, { id: 'c', speaker: 'engineer', text: 'No file yet.' }];
function game({ sound = true } = {}) {
  let t = 0, last = null, speaking = false, host = false, busy = false;
  const played = [], shown = [], faded = [];
  const voiceLine = (voice, text, { file }) => { if (!sound) return false; played.push(file); last = { state: 'loading', seconds: 4 }; return true; };
  const v = createStoryVoices({ lines: LINES, clock: () => t, now: () => t, busy: () => busy, radio: () => ({ onAir: () => host }),
    clipUrl: (who, id) => (who === 'engineer' ? null : `${who}/${id}`),
    audio: () => ({ voiceLine, fadeLine: () => { faded.push(1); speaking = false; }, speaking: () => speaking || last?.state === 'loading', voices: () => ({ air: last, speaking }) }),
    caption: { show: (name, text, s, heard) => shown.push([name, text, +s.toFixed(2), heard]), hide: () => shown.push(null) } });
  return { v, played, shown, faded, at: (s) => { t = s; v.frame(); }, host: (on) => { host = on; }, busy: (on) => { busy = on; },
    start() { last.state = 'playing'; speaking = true; v.frame(); }, end() { last.state = 'ended'; speaking = false; v.frame(); },
    other() { last = { state: 'playing', seconds: 2 }; speaking = true; v.frame(); }, cut() { speaking = false; v.frame(); }, fail() { last.state = 'failed'; v.frame(); } };
}

test('a story line plays its recording, shows its words while it is heard, and says when it is over', () => {
  const g = game(), ends = [];
  assert.equal(g.v.say('a', { onEnd: (ok) => ends.push(ok) }), true);
  assert.deepEqual(g.played, ['dax/' + lineId('Hey, cabbie!')]);
  g.at(1); assert.equal(g.shown.length, 0, 'no words before the voice');
  g.start(); g.at(2); assert.deepEqual(g.shown, [['Dax', 'Hey, cabbie!', 4.5, true]]);
  g.at(5); g.end();
  assert.equal(g.shown.at(-1), null); assert.deepEqual(ends, [true]);
  g.at(11); assert.equal(g.v.quietFor(), 6);
});

test('one voice at a time: nothing starts while the host, the race or another story line speaks, and nothing without a file', () => {
  const g = game();
  assert.equal(g.v.has('c'), false); assert.equal(g.v.say('c'), false); assert.equal(g.v.say('nobody'), false);
  g.host(true); assert.equal(g.v.speaking(), true); assert.equal(g.v.say('a'), false); g.host(false);
  g.busy(true); assert.equal(g.v.say('a'), false, 'not under the words of somebody else'); g.busy(false);
  assert.equal(g.v.say('a'), true); assert.equal(g.v.say('b'), false);
  g.start(); assert.equal(g.v.say('b'), false); g.end();
  assert.equal(g.v.say('b'), true);
});

test('with the sound off, or when the recording does not come, the words are written for as long as they take to read', () => {
  const off = game({ sound: false }), ends = [], onEnd = (ok) => ends.push(ok);
  assert.equal(off.v.say('a', { onEnd }), true);
  assert.deepEqual([off.played, off.shown], [[], [['Dax', 'Hey, cabbie!', 3.14, false]]]);
  off.at(2); assert.equal(off.v.speaking(), true); assert.equal(off.v.say('b'), false, 'one after the other');
  off.at(4); assert.deepEqual([ends, off.shown.at(-1)], [[true], null]); assert.equal(off.v.say('b'), true);
  const g = game(); g.v.say('a', { onEnd }); g.fail();
  assert.deepEqual(g.shown, [['Dax', 'Hey, cabbie!', 3.14, false]]); g.at(4); assert.equal(ends.length, 2);
});

test('a line of the race cuts a story line off: its words go, and the story hears that it was not finished', () => {
  for (const how of ['other', 'cut']) {
    const g = game(), ends = [];
    g.v.say('a', { onEnd: (ok) => ends.push(ok) }); g.start(); g[how]();
    assert.deepEqual(ends, [false]); assert.equal(g.shown.at(-1), null);
  }
});

test('when a race begins, the story line fades and goes; a line of somebody else goes on', () => {
  const g = game(), ends = [];
  g.v.say('a', { onEnd: (ok) => ends.push(ok) }); g.start(); g.v.frame(true);
  assert.deepEqual([g.faded.length, ends, g.shown.at(-1)], [1, [false], null]);
  g.other(); g.v.frame(true); assert.equal(g.faded.length, 1);
});

test('every story line has a speaker we know, a name of its own and one recording; no recording is left over', () => {
  const lines = JSON.parse(readFileSync(new URL('./lines.json', import.meta.url)));
  assert.equal(new Set(lines.map((l) => l.id)).size, lines.length);
  const want = new Set();
  for (const l of lines) {
    assert.ok(SPEAKERS[l.speaker], l.id);
    const file = `${l.speaker}/${lineId(l.text)}.mp3`;
    want.add(file);
    assert.ok(existsSync(new URL('../assets/story-voices/' + file, import.meta.url)), file);
  }
  const root = new URL('../assets/story-voices/', import.meta.url);
  for (const who of readdirSync(root)) for (const f of readdirSync(new URL(who + '/', root))) assert.ok(want.has(`${who}/${f}`), 'left over: ' + f);
});
