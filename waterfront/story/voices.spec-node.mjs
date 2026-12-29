import assert from 'node:assert/strict';
import test from 'node:test';
import { CHAPTERS } from './story.mjs';
import { CHAPTER_LINES, EVENT_LINES, STORY_VOICE_LINES, VOICES } from './voice-lines.mjs';
import { createDeeds, createStoryVoices, TIMES } from './voices.mjs';
import { attachStoryVoices } from './voices.js';
import { riderOf } from '../voices/riders.mjs';

const LINE_S = 6;
const store = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) }; };
/** A drive of `minutes`: world(t) gives what is so at second t; a line is on the air for six seconds. Returns every line with its second. */
function drive(voices, minutes, world = () => ({})) {
  const out = []; let until = -1;
  for (let i = 0; i < minutes * 240; i++) {
    const t = i / 4, w = { on: true, chapter: 'getaway', ...world(t) };
    if (w.event) voices.happened(w.event);
    const other = Boolean(w.talking), line = voices.step({ ...w, dt: 0.25, talking: other || t < until });
    if (line) { assert.ok(!other && t >= until, 'one voice at a time'); voices.said(line); out.push({ t, line }); until = t + LINE_S; }
  }
  return out;
}
const gaps = (list, end) => [0, ...list.map((x) => x.t)].map((t, i, all) => (all[i + 1] ?? end) - t);

test('the lines: twenty words at most, a known voice, an id of their own, every chapter of the story, and no kilometers or dashes', () => {
  assert.equal(new Set(STORY_VOICE_LINES.map((l) => l.id)).size, STORY_VOICE_LINES.length);
  assert.equal(new Set(STORY_VOICE_LINES.map((l) => l.text)).size, STORY_VOICE_LINES.length);
  for (const l of STORY_VOICE_LINES) {
    assert.ok(l.text.split(/\s+/).length <= 20, l.text);
    assert.ok(VOICES[l.speaker], l.speaker);
    assert.doesNotMatch(l.text, /\d|kilomet|—|–|\$|&|@|kerb/i, l.text);
  }
  assert.deepEqual(Object.keys(CHAPTER_LINES), CHAPTERS.map((c) => c.id));
  for (const [id, lines] of Object.entries(CHAPTER_LINES)) {
    assert.ok(lines.length >= 12, id);
    assert.ok(new Set(lines.map(([who]) => who)).size >= 3, id);
  }
});

test('a ten-minute drive: at least nine lines, never 80 s of silence, 25 s between two, nothing twice, four speakers', () => {
  const list = drive(createStoryVoices(), 10, (t) => ({ rider: t > 200 && t < 330 ? 'rider-1' : null }));
  assert.ok(list.length >= 9 && list.length <= 13, String(list.length));
  assert.ok(Math.max(...gaps(list, 600)) <= 80);
  assert.ok(Math.min(...gaps(list, 600).slice(1, -1)) >= 25);
  assert.equal(new Set(list.map((x) => x.line.id)).size, list.length);
  assert.ok(new Set(list.map((x) => x.line.speaker)).size >= 4);
});

test('short rides, one after another: riders speak, and the story still goes on between them', () => {
  // (30 s aboard, 20 s to the next one; every rider has a voice)
  const list = drive(createStoryVoices(), 10, (t) => ({ rider: t % 50 < 30 ? 'rider-' + (1 + Math.floor(t / 50) % 3) : null }));
  const riders = list.filter((x) => x.line.when === 'rider').length, story = list.filter((x) => x.line.when === 'story').length;
  assert.ok(riders >= 2 && story >= 4, riders + ' riders, ' + story + ' of the story');
  assert.ok(list.length <= 16 && Math.min(...gaps(list, 600).slice(1, -1)) >= 25, String(list.length));
  list.forEach((x, i) => assert.ok(x.line.when !== 'rider' || ![list[i - 1], list[i - 2]].some((o) => o?.line.when === 'rider'), 'riders too often'));
});

test('a line that another voice cut off comes again, once', () => {
  const v = createStoryVoices(), first = [];
  for (let i = 0; first.length < 3 && i < 2000; i++) { const line = v.step({ dt: 0.25, on: true, chapter: 'getaway' }); if (line) { v.said(line); first.push(line.id); v.cutOff(line); } }
  assert.equal(first[0], first[1]); assert.notEqual(first[1], first[2]);
});

test('a chapter is told in its order, with something light between', () => {
  const list = drive(createStoryVoices(), 20), story = list.filter((x) => x.line.when === 'story');
  assert.deepEqual(story.map((x) => x.line.order), story.map((_, i) => i));
  assert.ok(list.some((x) => x.line.when === 'free'));
  assert.ok(story.length > list.length / 2);
});

test('an hour of driving: still a line a minute, and none twice within ten minutes', () => {
  const list = drive(createStoryVoices(), 60, () => ({ chapter: null })), at = new Map();
  for (const { t, line } of list) { assert.ok(t - (at.get(line.id) ?? -Infinity) >= 600, line.id); at.set(line.id, t); }
  assert.ok(Math.max(...gaps(list, 3600)) <= 80);
});

test('silent while a mission, a race or a surprise speaks and for 6 s after it, on foot, and with nothing to hear', () => {
  const other = (t) => t % 40 < 4, list = drive(createStoryVoices(), 10, (t) => ({ talking: other(t) }));
  assert.ok(list.length <= 1); // (somebody else speaks every 40 s: after the first line nobody of the story needs to)
  const some = drive(createStoryVoices(), 10, (t) => ({ talking: t > 60 && t < 100 }));
  for (const { t } of some) assert.ok(t <= 60 || t >= 100 + TIMES.after);
  assert.equal(drive(createStoryVoices(), 5, () => ({ on: false })).length, 0);
  assert.equal(drive(createStoryVoices(), 5, () => ({ has: () => false })).length, 0);
});

test('what just happened is spoken about within 5 s; a race weighs more than a jump; old news is not told', () => {
  for (const kind of Object.keys(EVENT_LINES)) {
    const list = drive(createStoryVoices(), 2, (t) => ({ event: t === 50 ? kind : null })), hit = list.find((x) => x.line.when === kind);
    assert.ok(hit && hit.t - 50 <= 5, kind);
  }
  const both = drive(createStoryVoices(), 2, (t) => ({ event: t === 50 ? 'race-won' : t === 50.25 ? 'jump' : null, on: t < 48 || t > 52 }));
  assert.ok(both.some((x) => x.line.when === 'race-won') && !both.some((x) => x.line.when === 'jump'));
  const late = drive(createStoryVoices(), 2, (t) => ({ event: t === 50 ? 'jump' : null, on: t < 48 || t > 70 }));
  assert.ok(!late.some((x) => x.line.when === 'jump'));
});

test('only what is recorded is said: the story goes on with the next line that is there', () => {
  const list = drive(createStoryVoices(), 10, () => ({ has: (l) => l.when !== 'story' || l.order % 2 === 1 }));
  assert.ok(list.filter((x) => x.line.when === 'story').every((x) => x.line.order % 2 === 1));
  assert.ok(list.length >= 9);
});

test('after a reload the next lines come first; a damaged record begins again; the story again tells them again', () => {
  const kept = store(), first = drive(createStoryVoices({ store: kept }), 5).map((x) => x.line.id), next = createStoryVoices({ store: kept });
  assert.ok(drive(next, 5).every((x) => !first.includes(x.line.id)));
  next.again();
  assert.equal(drive(createStoryVoices({ store: kept }), 1)[0].line.id, first[0]);
  assert.ok(drive(createStoryVoices({ store: { getItem: () => '{oops', setItem() { throw Error('full'); } } }), 2).length > 0);
});

test('a rider speaks once in a while on their own ride, always with the same voice', () => {
  const list = drive(createStoryVoices(), 6, () => ({ rider: 'rider-3' })), said = list.filter((x) => x.line.when === 'rider');
  assert.ok(said.length >= 1 && said.length <= 3 && said.every((x) => x.line.speaker === 'rider-3'));
  assert.ok(list.every((x, i) => !i || x.line.when !== 'rider' || list[i - 1].line.when !== 'rider'));
  assert.equal(riderOf('trip-9'), riderOf('trip-9'));
});

test('deeds: a second in the air, a hard hit, a flat-out stretch; a small bump and a car put elsewhere are none', () => {
  const run = (steps) => { const d = createDeeds(); return steps.flatMap((c) => d({ speed: 20, grounded: true, hits: 0, impactSpeed: 0, ...c }, 1 / 60) ?? []); };
  const many = (n, c) => Array.from({ length: n }, () => c);
  assert.deepEqual(run([...many(70, { grounded: false }), {}]), ['jump']);
  assert.deepEqual(run([...many(30, { grounded: false }), {}]), []);
  assert.deepEqual(run([{}, { hits: 1, impactSpeed: 15 }, { hits: 1, impactSpeed: 15 }]), ['crash']);
  assert.deepEqual(run([{}, { hits: 1, impactSpeed: 3 }, { speed: 0 }]), []);
  assert.deepEqual(run(many(600, { speed: 56 })), ['fast']);
});

test('a long mission is not silent: a light word after a while, nothing of the story, and nothing under its start card', () => {
  const said = [], phase = { now: 'live' };
  globalThis.__fogStoryVoices = { say: (id) => { said.push(id); return true; }, has: () => true, speaking: () => false };
  globalThis.__fogMissions = { phase: () => phase.now, live: () => 'getaway', nextChapter: () => 'getaway' };
  try {
    const voices = attachStoryVoices({}), state = { driving: true, menu: false, map: false, racing: false, run: null, mission: true, paid: false, fare: null };
    const play = (seconds) => { for (let i = 0; i < seconds * 60; i++) voices.frame({ state, g: { car: { speed: 20, grounded: true, hits: 0 } }, ticks: 1 }); };
    phase.now = 'card'; play(60); assert.equal(said.length, 0);
    phase.now = 'live'; play(120);
    assert.ok(said.length >= 2, String(said)); assert.ok(said.every((id) => STORY_VOICE_LINES.find((l) => l.id === id).when === 'free'), String(said));
    state.mission = false; play(60); assert.ok(said.some((id) => STORY_VOICE_LINES.find((l) => l.id === id).when === 'story'), 'the story goes on after it');
    // (where the people of the mission speak themselves, nobody else has a word)
    said.length = 0; state.mission = true; globalThis.__fogMissions.speaks = () => true; play(120); assert.deepEqual(said, []);
  } finally { delete globalThis.__fogStoryVoices; delete globalThis.__fogMissions; }
});

test('Robot night: nobody tells jokes or the story while the robots come, and in the morning it goes on', () => {
  const said = []; let dark = true;
  globalThis.__fogStoryVoices = { say: (id) => { said.push(id); return true; }, has: () => true, speaking: () => false };
  globalThis.__fogMissions = { phase: () => null, live: () => null, nextChapter: () => 'robot-night' };
  try {
    const voices = attachStoryVoices({ night: { on: () => dark } }), state = { driving: true, menu: false, map: false, racing: false, run: null, mission: false, paid: false, fare: null };
    const play = (seconds) => { for (let i = 0; i < seconds * 60; i++) voices.frame({ state, g: { car: { speed: 20, grounded: true, hits: 0 } }, ticks: 1 }); };
    play(190); assert.deepEqual(said, []);
    dark = false; play(60); assert.ok(said.length >= 1);
  } finally { delete globalThis.__fogStoryVoices; delete globalThis.__fogMissions; }
});
