import test from 'node:test';
import assert from 'node:assert/strict';
import { RECORDS_KEY, bestLine, bestRows, createRaceRecords, ladderWins, nextUp } from './records.mjs';
import { raceClock } from './course.mjs';
import { COURSES } from './courses.mjs';

const memory = (seed = {}) => { const m = new Map(Object.entries(seed)); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)) }; };
const place = (n) => ['1st', '2nd', '3rd'][n - 1] ?? n + 'th';
const at = (level) => COURSES.find((c) => c.level === level);

test('the best time and the best place are kept apart, and last over a reload', () => {
  const storage = memory(), r = createRaceRecords(storage);
  assert.equal(r.get('wharf'), null);
  assert.equal(r.finished('wharf', { seconds: 80, place: 1 }).before, null);
  assert.deepEqual(r.finished('wharf', { seconds: 75, place: 4 }).before, { seconds: 80, place: 1, races: 1 });
  assert.deepEqual(createRaceRecords(storage).get('wharf'), { seconds: 75, place: 1, races: 2 });
});

test('a race with no time or no place keeps no record', () => {
  const r = createRaceRecords(memory());
  for (const bad of [{ seconds: undefined, place: 8 }, { seconds: NaN, place: 1 }, { seconds: 0, place: 1 }, { seconds: 70, place: 0 }]) assert.equal(r.finished('wharf', bad), null);
  assert.deepEqual(r.all(), {});
});

test('a broken or blocked storage does not stop a race', () => {
  assert.deepEqual(createRaceRecords(memory({ [RECORDS_KEY]: '{broken' })).all(), {});
  assert.deepEqual(createRaceRecords(memory({ [RECORDS_KEY]: '{"courses":{"wharf":{"seconds":"x"}}}' })).all(), {});
  const blocked = createRaceRecords({ getItem() { throw Error('blocked'); }, setItem() { throw Error('blocked'); } });
  blocked.finished('wharf', { seconds: 80, place: 2 });
  assert.equal(blocked.get('wharf').seconds, 80);
  assert.equal(createRaceRecords(null).get('constructor'), null);
});

test('the card says first finish, a new best, or how far off it was', () => {
  const r = createRaceRecords();
  assert.deepEqual(bestRows(r.finished('ggp', { seconds: 100, place: 3 }), raceClock), [['Best time', 'First finish']]);
  assert.deepEqual(bestRows(r.finished('ggp', { seconds: 97.5, place: 3 }), raceClock), [['Best time', 'New best by 2.5 s']]);
  assert.deepEqual(bestRows(r.finished('ggp', { seconds: 98.7, place: 3 }), raceClock), [['Best time', raceClock(97.5) + ' (+1.2 s)']]);
  assert.deepEqual(bestRows(null, raceClock), []);
  assert.equal(bestLine(r.get('ggp'), raceClock, place), 'Your best ' + raceClock(97.5) + ' · 3rd');
  assert.equal(bestLine(null, raceClock, place), '');
});

test('a podium place goes one level up; below it, at the top and off the ladder there is no next race', () => {
  for (let level = 1; level < 12; level++) assert.equal(nextUp(COURSES, at(level), 3), at(level + 1));
  assert.equal(nextUp(COURSES, at(4), 4), null);
  assert.equal(nextUp(COURSES, at(12), 1), null);
  assert.equal(nextUp(COURSES, COURSES.find((c) => c.north), 1), null);
  assert.equal(nextUp(COURSES, COURSES.find((c) => c.opening), 1), null);
});

test('the ladder count takes first places on ladder courses only', () => {
  const r = createRaceRecords();
  r.finished(at(1).id, { seconds: 90, place: 1 });
  r.finished(at(2).id, { seconds: 90, place: 2 });
  r.finished('north', { seconds: 90, place: 1 });
  assert.deepEqual(ladderWins(COURSES, r), { won: 1, of: 12 });
});
