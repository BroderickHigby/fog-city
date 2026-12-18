// LC_ALL=C node --test waterfront/progress/open-city.spec-node.mjs
// The owner's ruling (2026-11-29): the city is open from the start. Progress never locks, hides or
// greys a district, a street, a course or a sight.
import assert from 'node:assert/strict';
import test from 'node:test';
import { CATALOG, KINDS } from './catalog.mjs';
import { defaultProgress, validate } from './store.mjs';
import { STORIES } from './rivals-story.mjs';
import { COURSES } from '../race/courses.mjs';

const PLACE = /district|street|course|sight|neighbo(u)?rhood|area|zone|region|place|landmark/i;

test('no kind of item is a place', () => {
  for (const k of KINDS) assert.ok(!PLACE.test(k), k);
  assert.deepEqual([...KINDS].sort(), ['car', 'horn', 'paint', 'upgrade']);
});

test('no item has a field that locks a place', () => {
  for (const k of KINDS) for (const it of CATALOG[k]) {
    for (const key of Object.keys(it)) assert.ok(!PLACE.test(key) && !/lock|gate|require|unlocks/i.test(key), it.id + '.' + key);
  }
});

test('an earn rule rewards driving and opens nothing: no place in it, no lock', () => {
  for (const k of KINDS) for (const it of CATALOG[k]) {
    if (!it.earn) continue;
    assert.ok(['rank', 'relic-set', 'relic-all', 'city'].includes(it.earn.by), it.id);
    for (const [key, value] of Object.entries(it.earn)) {
      assert.ok(!PLACE.test(key) && !/lock|gate|require|unlocks/i.test(key), it.id + '.earn.' + key);
      if (key === 'by') assert.ok(!PLACE.test(value), it.id + '.earn.by');
    }
  }
});

test('the store has no field for a place, and drops one that a save brings', () => {
  const d = defaultProgress();
  const keys = JSON.stringify(Object.keys(d)) + JSON.stringify(Object.keys(d.owned));
  assert.ok(!PLACE.test(keys), keys);
  const v = validate({ version: 1, owned: { paint: [], district: ['mission'] }, locked: ['ggp'], courses: { ggp: false } });
  assert.ok(!('district' in v.owned) && !('locked' in v) && !('courses' in v));
});

test('the stories name only courses that exist, and only as a rival\'s home', () => {
  const ids = new Set(COURSES.map((c) => c.id));
  for (const s of Object.values(STORIES)) {
    assert.ok(ids.has(s.home), s.home);
    for (const key of Object.keys(s)) assert.ok(!/lock|gate|require/i.test(key), key);
  }
});
