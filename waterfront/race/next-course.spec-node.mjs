// LC_ALL=C node --test waterfront/race/next-course.spec-node.mjs
import assert from 'node:assert/strict';
import test from 'node:test';
import { nextCourseId, followOnId, longOnId } from './next-course.mjs';

test('a pick from the course list wins', () => {
  assert.equal(nextCourseId({ pick: 'wharf', rematch: false, current: 'north', fallback: 'north' }), 'wharf');
  assert.equal(nextCourseId({ pick: 'ggp', rematch: true, current: 'wharf', fallback: 'north' }), 'ggp');
});

test('a rematch races the same course again (playthrough race-wharf: it went to the north course)', () => {
  for (const id of ['wharf', 'ggp', 'alamo', 'hills', 'opening', 'north']) assert.equal(nextCourseId({ rematch: true, current: id, fallback: 'north' }), id);
});

test('an offer or the menu with no pick is the first course', () => {
  assert.equal(nextCourseId({ rematch: false, current: 'wharf', fallback: 'north' }), 'north');
  assert.equal(nextCourseId({ fallback: 'north' }), 'north');
});

test('race/index.js takes the course of a race from nextCourseId, with the rematch flag of the accept event', async () => {
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('./index.js', import.meta.url), 'utf8');
  assert.match(src, /nextCourseId\(\{ pick: pendingPick, rematch: e\.rematch, current: course\?\.id/);
});
test('race to race: a podium goes up the ladder, else the ladder\'s next course (never the same one), the opening race to the first level', () => {
  const ladder = [{ id: 'alamo' }, { id: 'ocean' }, { id: 'california' }];
  assert.equal(followOnId({ next: 'ocean', current: 'alamo', ladder }), 'ocean');
  assert.equal(followOnId({ next: null, current: 'ocean', ladder }), 'california');
  assert.equal(followOnId({ next: null, current: 'california', ladder }), 'alamo');
  assert.equal(followOnId({ next: null, current: 'alamo', ladder: [{ id: 'alamo' }] }), 'alamo');
  assert.equal(followOnId({ next: null, current: 'opening', ladder }), 'alamo');
  assert.equal(followOnId({ next: null, current: 'north', ladder: [] }), 'north');
  assert.equal(followOnId({}), null);
});

test('a trainer rider goes on to the long courses, round, from any race; none of them: null', () => {
  const longs = [{ id: 'park-beach' }, { id: 'ocean-loop' }, { id: 'geary-beach' }];
  assert.equal(longOnId({ current: 'opening', longs }), 'park-beach');
  assert.equal(longOnId({ current: 'park-beach', longs }), 'ocean-loop');
  assert.equal(longOnId({ current: 'geary-beach', longs }), 'park-beach');
  assert.equal(longOnId({ current: 'alamo', longs: [] }), null);
});
