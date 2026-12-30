// LC_ALL=C node --test waterfront/race/long-races.spec-node.mjs
// Long, flat races for a smart trainer (owner on the trainer, 2026-12-29: "a lot longer races with maybe less curves"):
// each long course is 10 to 25 km (4 to 9 minutes at 100 mph), has at most 0.7 corners a km and none sharper than 110°,
// climbs at most 8 m a km and no 100 m of it steeper than 7 %; with a trainer connected the race list shows them first.
import assert from 'node:assert/strict';
import test from 'node:test';
import { COURSES } from './courses.mjs';
import { raceMinutes, trainerOrder, TRAINER_PACE } from './long-races.mjs';
import { loadRaceCity } from './field-table.mjs';

const LONG = ['park-beach', 'ocean-loop', 'geary-beach'];

test('three long courses, off the ladder, the gentlest first', () => {
  assert.deepEqual(COURSES.filter((c) => c.long).map((c) => c.id), LONG);
  for (const c of COURSES.filter((c) => c.long)) assert.equal(c.level, undefined, c.id + ' is off the ladder');
});

test('with a trainer the long courses lead the list in their own order; without one the list is nearest first', () => {
  const item = (id, dist, long = false) => ({ course: { id, long }, dist });
  const near = [item('alamo', 10), item('ocean-loop', 900, true), item('castro', 1200), item('park-beach', 3000, true)];
  assert.deepEqual(trainerOrder(near, { trainer: false, order: LONG }).map((it) => it.course.id), ['alamo', 'ocean-loop', 'castro', 'park-beach']);
  assert.deepEqual(trainerOrder(near, { trainer: true, order: LONG }).map((it) => it.course.id), ['park-beach', 'ocean-loop', 'alamo', 'castro']);
  assert.equal(raceMinutes({ length: TRAINER_PACE * 60 * 4.2 }), 4);
});

const city = await loadRaceCity();
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
/** What a rider meets on course c: { km, minutes, corners (over 34° in 40 m), sharpest (°), climb (m), steepest (% over 100 m up) }. */
function measure(c) {
  const r = c.route;
  let corners = 0, sharpest = 0, inBend = false, climb = 0, steepest = 0;
  for (let s = c.start; s < c.finish; s += 5) {
    const t = Math.abs(wrap(r.at(s + 20).heading - r.at(s - 20).heading));
    sharpest = Math.max(sharpest, t);
    if (t > .6 && !inBend) { corners++; inBend = true; } else if (t < .3) inBend = false;
  }
  for (let s = c.start; s + 100 <= c.finish; s += 100) {
    const a = r.at(s), b = r.at(s + 100), rise = city.ground(b.x, b.z) - city.ground(a.x, a.z);
    if (rise > 0) { climb += rise; steepest = Math.max(steepest, rise); }
  }
  return { km: c.length / 1000, minutes: c.length / TRAINER_PACE / 60, corners, sharpest: sharpest * 180 / Math.PI, climb, steepest };
}

test('each long course: 10 to 25 km, few and gentle corners, a flat climb', () => {
  for (const id of LONG) {
    const c = city.courses.find((x) => x.id === id), m = measure(c), at = id + ' ' + JSON.stringify(m);
    assert.ok(m.km >= 10 && m.km <= 25, at);
    assert.ok(m.minutes >= 3.5 && m.minutes <= 9, at);
    assert.ok(m.corners / m.km <= .7, at);
    assert.ok(m.sharpest <= 110, at);
    assert.ok(m.climb / m.km <= 8, at);
    assert.ok(m.steepest <= 7, at);
  }
  // (a ladder course for comparison: Golden Gate Park's loop has over 2 corners a km)
  const ggp = measure(city.courses.find((x) => x.id === 'ggp'));
  assert.ok(ggp.corners / ggp.km > 2, JSON.stringify(ggp));
});

test('a course of more than one lap says which lap the player is on', async () => {
  const { lapOf } = await import('./long-races.mjs');
  const loop = { closed: true, laps: 2, start: 130, lapLength: 11165 };
  assert.equal(lapOf(loop, 130), 1);
  assert.equal(lapOf(loop, 130 + 11164), 1);
  assert.equal(lapOf(loop, 130 + 11166), 2);
  assert.equal(lapOf(loop, 130 + 30000), 2, 'never past the last lap');
  assert.equal(lapOf({ ...loop, laps: 1 }, 5000), 0, 'one lap: nothing said');
  assert.equal(lapOf({ laps: 1, start: 130 }, 5000), 0, 'an open course: nothing said');
  const race = (await import('node:fs')).readFileSync(new URL('./index.js', import.meta.url), 'utf8');
  assert.match(race, /'Lap ' \+ lap \+ '\/' \+ course\.laps/);
});
