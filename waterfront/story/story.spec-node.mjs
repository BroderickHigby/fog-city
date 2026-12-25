// The story (issue 573): one order, one reason for each chapter, and always one that comes next.
import test from 'node:test';
import assert from 'node:assert/strict';
import { ICONS } from '../missions/icons.mjs';
import { LIMITS as ROW, MISSIONS } from '../missions/table.mjs';
import { nextChapter, secondWanted } from '../sticky/mission-offer.mjs';
import { CHAPTERS, createStory, LAST, LIMITS, TRIES } from './story.mjs';
import { lastRace } from './last-race.mjs';
import { robotNight, survived } from './robot-night.mjs';

const shelf = () => { const kept = new Map(); return { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v) }; };
const all = () => true, ids = CHAPTERS.map((c) => c.id);

test('whoever wins each chapter plays them in the order of the story, and Dax has a word for each', () => {
  const s = createStory(shelf()), played = [];
  for (let c = s.next(all); c; c = s.next(all)) { played.push(c.id); assert.equal(s.why(c.id), c.why); assert.equal(s.ended(c.id, true), c.dax); }
  assert.deepEqual(played, ['getaway', 'robotaxi', 'bomb', 'heist', 'robot-night', 'last-race']);
  assert.equal(s.over(), true); assert.equal(s.next(all), null); assert.equal(s.lastOpen(all), true, 'and again as often as one likes');
  assert.equal(s.ended('bomb', true), null, 'a chapter that is played again is only a game'); assert.equal(s.why('bomb'), null);
});

test('a line of the story is at most eight words', () => {
  for (const c of CHAPTERS) for (const t of [c.why, c.dax]) assert.ok(t.split(/\s+/).length <= LIMITS.words && t.length <= LIMITS.letters + 10, t);
  for (const c of CHAPTERS) assert.ok(c.why.length <= LIMITS.letters, c.why);
});

test('nobody is stuck: a chapter begun twice is over, won or not; only the last race has to be won', () => {
  const s = createStory(shelf());
  for (let i = 0; i < TRIES; i++) { assert.equal(s.next(all).id, 'getaway'); assert.equal(s.ended('getaway', false), null); }
  assert.equal(s.next(all).id, 'robotaxi');
  assert.equal(s.ended('getaway', true), CHAPTERS[0].dax, 'it can still be won');
  for (const id of ids) if (id !== LAST) { s.ended(id, false); s.ended(id, false); }
  for (let i = 0; i < 5; i++) { assert.equal(s.next(all).id, LAST); s.ended(LAST, false); }
  assert.equal(s.over(), false); s.ended(LAST, true); assert.equal(s.over(), true);
});

test('a chapter whose game is not here is left out, and the last race waits for the others that are', () => {
  const s = createStory(shelf()), has = (id) => ['getaway', 'robotaxi', 'bomb', LAST].includes(id);
  assert.equal(s.lastOpen(has), false); assert.deepEqual(s.steps(has), ['next', 'open', 'open', 'open']);
  for (const id of ['getaway', 'robotaxi', 'bomb']) { assert.equal(s.next(has).id, id); s.ended(id, true); }
  assert.equal(s.lastOpen(has), true); assert.equal(s.next(has).id, LAST); assert.deepEqual(s.steps(has), ['done', 'done', 'done', 'next']);
  assert.equal(s.next(all).id, 'heist', 'it comes in once its game is here');
});

test('the chapter is kept, damaged notes begin it again, and it can be begun again on purpose', () => {
  const store = shelf(), s = createStory(store);
  s.ended('getaway', true); s.ended('robotaxi', false);
  assert.equal(createStory(store).next(all).id, 'robotaxi'); createStory(store).ended('robotaxi', false); assert.equal(createStory(store).next(all).id, 'bomb');
  const back = createStory(store); back.again(); assert.equal(createStory(store).next(all).id, 'getaway');
  for (const bad of ['{', '7', '{"won":3,"tries":{"getaway":"x"}}']) assert.equal(createStory({ getItem: () => bad, setItem() { throw Error('full'); } }).next(all).id, 'getaway');
  const off = createStory(null, { on: false }); assert.equal(off.next(all), null); assert.equal(off.why('getaway'), null); assert.equal(off.ended('getaway', true), null); assert.equal(off.lastOpen(all), false);
});

test('each chapter that is in the table stands there in the order of the story, and the last race is a row like the others', () => {
  const rows = MISSIONS.map((r) => r.id).filter((id) => ids.includes(id));
  assert.deepEqual(rows, ids.filter((id) => rows.includes(id)));
  const row = lastRace(() => true);
  assert.ok(row.name.length <= ROW.name && row.goal.length <= ROW.goal && ICONS[row.icon]); assert.ok(!MISSIONS.some((r) => r.id === row.id)); assert.ok(row.spots.every((s) => s.place.length <= ROW.place));
});

test('the line at the map names the next chapter, and the getaway follows a race only while it is that chapter', () => {
  const at = (id) => ({ chapter: () => ({ id, name: 'Name', color: '#fff', x: 1, z: 2, offered: false }) });
  assert.deepEqual(nextChapter(at('bomb'), false, false), { x: 1, z: 2, label: 'Name', key: 'Y', color: '#fff', offered: false, story: 'bomb' });
  assert.equal(nextChapter(at('bomb'), true).key, null); assert.equal(nextChapter(at('bomb'), false, true).key, 'D-pad ↓'); assert.equal(nextChapter(null), null); assert.equal(nextChapter({ chapter: () => null }), null);
  // (a phone has room for two words beside the map)
  assert.equal(nextChapter({ chapter: () => ({ id: 'bomb', name: 'Bomb on board', brief: 'The bomb' }) }, true).label, 'The bomb');
  for (const row of [...MISSIONS.filter((r) => ids.includes(r.id)), lastRace(() => true)]) assert.ok((row.brief ?? row.name).split(' ').length <= 2, row.id);
  assert.equal(secondWanted(at('getaway')), true); assert.equal(secondWanted(at('bomb')), false); assert.equal(secondWanted(null), true);
});

test('Robot night is a chapter where there are guns, and is left out where there are none', () => {
  const row = robotNight(() => true);
  assert.equal(row.id, ids[ids.indexOf(LAST) - 1], 'it comes right before the last race');
  assert.ok(row.name.length <= ROW.name && row.goal.length <= ROW.goal && ICONS[row.icon]); assert.ok(row.spots.every((s) => s.place.length <= ROW.place)); assert.ok((row.brief ?? row.name).split(' ').length <= 2);
  assert.ok(!MISSIONS.some((r) => r.id === row.id));
  const before = () => { const s = createStory(shelf()); for (const id of ids.slice(0, ids.indexOf('robot-night'))) s.ended(id, true); return s; };
  const s = before(); assert.equal(s.next(all).id, 'robot-night'); assert.equal(s.lastOpen(all), false);
  assert.match(s.ended('robot-night', survived('time')), /One race/); assert.equal(s.next(all).id, LAST);
  const lost = before(); assert.equal(lost.ended('robot-night', survived('over')), null); assert.equal(lost.next(all).id, 'robot-night', 'once more');
  lost.ended('robot-night', survived('blocked')); assert.equal(lost.next(all).id, LAST, 'nobody has to win it');
  assert.equal(before().next((id) => id !== 'robot-night').id, LAST, 'on a phone');
});

test('no start card has more than twelve words with the reason it is played', () => {
  for (const row of [...MISSIONS, robotNight(() => true), lastRace(() => true)]) {
    const why = CHAPTERS.find((c) => c.id === row.id)?.why ?? row.name;
    assert.ok((why + ' ' + row.goal).split(' ').length <= 12, row.id);
  }
});
