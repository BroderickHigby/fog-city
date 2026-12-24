// LC_ALL=C node --test waterfront/race/street-corners.spec-node.mjs
// The owner's task board, 2026-12-24, "Cars flip or get boxed in at known street corners". Its tests, in races of 24 cars:
// at each place no flip without a hit and nobody stands longer than 5 s; in the Russian Hill race at least 20 cars finish.
// The rivals drove into the back of slower cars at 100 mph, so nearly every flip had a hit: the flips of a whole race are held too.
import assert from 'node:assert/strict';
import test from 'node:test';
import { PLACES, near, watchCourses } from './street-corners.mjs';

/** The most flips in five races of a course: half of the count of 2026-12-24 (145, 79, 53, 68) or less. */
const MOST = { hills: 72, ggp: 39, wharf: 26, lombard: 34 };
const races = await watchCourses(Object.keys(MOST), [1, 2, 3, 4, 5]);

for (const place of PLACES) test(`${place.name}: no flip without a hit, and no car stands longer than 5 s`, () => {
  const rows = races.filter((r) => r.course === place.course);
  assert.equal(rows.length, 5);
  assert.deepEqual(rows.flatMap((r) => near(place, r.flips)).filter((f) => f.cause === 'none'), []);
  assert.deepEqual(rows.flatMap((r) => near(place, r.stands)).filter((s) => s.s > 5), []);
});
for (const course of Object.keys(MOST)) test(`${course}: rivals do not run into slower cars and walls all the time, and nobody stands longer than 5 s`, () => {
  const rows = races.filter((r) => r.course === course), flips = rows.flatMap((r) => r.flips);
  assert.ok(flips.length <= MOST[course], `${flips.length} flips in five races, at most ${MOST[course]}`);
  assert.deepEqual(rows.flatMap((r) => r.stands).filter((s) => s.s > 5), []);
});
test('Russian Hill: at least 20 of 24 cars finish', () => {
  for (const r of races.filter((q) => q.course === 'hills')) assert.ok(r.cars === 24 && r.finished >= 20, `race ${r.seed}: ${r.finished} of ${r.cars}`);
});
