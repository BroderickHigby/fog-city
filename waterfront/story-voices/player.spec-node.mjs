import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, existsSync, readFileSync } from 'node:fs';
import { createStoryVoices, SPEAKERS } from './player.mjs';
import { lineId } from '../voices/lines.mjs';

const LINES = [{ id: 'a', speaker: 'dax', text: 'Hey, cabbie!' }, { id: 'b', speaker: 'bayfm', text: 'Step on it!' }, { id: 'c', speaker: 'engineer', text: 'No file yet.' }];
function game({ sound = true, captions = false } = {}) {
  let t = 0, last = null, speaking = false, host = false, busy = false;
  const played = [], shown = [], faded = [];
  const voiceLine = (voice, text, { file }) => { if (!sound) return false; played.push(file); last = { state: 'loading', seconds: 4 }; return true; };
  const v = createStoryVoices({ lines: LINES, clock: () => t, captions: () => captions, busy: () => busy, radio: () => ({ onAir: () => host }),
    clipUrl: (who, id) => (who === 'engineer' ? null : `${who}/${id}`),
    audio: () => ({ voiceLine, fadeLine: () => { faded.push(1); speaking = false; }, speaking: () => speaking || last?.state === 'loading', voices: () => ({ air: last, speaking }) }),
    caption: { show: (name, text, s) => shown.push([name, text, s]), hide: () => shown.push(null) } });
  return { v, played, shown, faded, at: (s) => { t = s; v.frame(); }, host: (on) => { host = on; }, busy: (on) => { busy = on; },
    fail() { last.state = 'failed'; speaking = false; v.frame(); },
    start() { last.state = 'playing'; speaking = true; v.frame(); }, end() { last.state = 'ended'; speaking = false; v.frame(); },
    other() { last = { state: 'playing', seconds: 2 }; speaking = true; v.frame(); }, cut() { speaking = false; v.frame(); } };
}

test('a story line plays its recording, shows only who speaks, and says when it is over', () => {
  const g = game(), ends = [];
  assert.equal(g.v.say('a', { onEnd: (ok) => ends.push(ok) }), true);
  assert.deepEqual(g.played, ['dax/' + lineId('Hey, cabbie!')]);
  g.at(1); assert.equal(g.shown.length, 0, 'no words before the voice');
  g.start(); g.at(2); assert.deepEqual(g.shown, [['Dax', '', 4.5]]);
  g.at(5); g.end();
  assert.equal(g.shown.at(-1), null); assert.deepEqual(ends, [true]);
  g.at(11); assert.equal(g.v.quietFor(), 6);
});

test('one voice at a time: nothing starts while the host, the race or another story line speaks', () => {
  const g = game();
  assert.equal(g.v.has('c'), false); assert.equal(g.v.say('nobody'), false);
  g.host(true); assert.equal(g.v.speaking(), true); assert.equal(g.v.say('a'), false); g.host(false);
  g.busy(true); assert.equal(g.v.say('a'), false, 'not under the words of somebody else'); g.busy(false);
  assert.equal(g.v.say('a'), true); assert.equal(g.v.say('b'), false);
  g.start(); assert.equal(g.v.say('b'), false); g.end();
  assert.equal(g.v.say('b'), true);
});

test('the words show too when the player turned captions on', () => {
  const g = game({ captions: true });
  g.v.say('a'); g.start(); assert.deepEqual(g.shown, [['Dax', 'Hey, cabbie!', 4.5]]);
});

test('a line that cannot be heard is written: sound off, no recording, or a recording that does not load', () => {
  const off = game({ sound: false }), none = game(), broken = game();
  assert.equal(off.v.say('a'), true); assert.equal(none.v.say('c'), true);
  assert.equal(broken.v.say('a'), true); broken.fail();
  for (const [g, name, words] of [[off, 'Dax', 'Hey, cabbie!'], [none, 'Nell', 'No file yet.'], [broken, 'Dax', 'Hey, cabbie!']]) {
    assert.deepEqual(g.shown[0].slice(0, 2), [name, words]);
    assert.equal(g.v.say('b'), false, 'one at a time, also when it is only written');
    g.at(2); assert.equal(g.shown.length, 1);
    g.at(20); assert.equal(g.shown.at(-1), null); assert.equal(g.v.quietFor(), 18, 'its last frame counts as spoken');
  }
  const g = game({ sound: false }); g.v.say('a'); g.v.frame(true); assert.equal(g.shown.at(-1), null, 'a race begins: the words go');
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
