// LC_ALL=C node --test waterfront/sticky/first-race.spec-node.mjs
// S0, the opening race: the course (2 to 3 km, Beach St by Pier 39 to the Ferry Building, one easy
// drift corner, the sights at the right metres) and the first race's tune (a new player, no
// boost, no drift, a cautious top speed, finishes in the top three).
import assert from 'node:assert/strict';
import test from 'node:test';
import { loadRaceCity } from '../race/field-table.mjs';
import { runNoviceRace, NOVICE } from './novice-race.mjs';
import { seedOf } from '../race/rival-driver.mjs';
import { OPENING_SIGHTS, sightAt, openingWanted } from './opening-course.mjs';
import { toLocal } from '../../src/geo/project.ts';

const city = await loadRaceCity();
const course = city.courses.find((c) => c.id === 'opening');
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

test('the opening course is registered and runs 2 to 3 km from Pier 39 south to the Ferry Building', () => {
  assert.ok(course, 'courses.mjs registers the opening course');
  assert.ok(course.length >= 2000 && course.length <= 3000, course.length.toFixed(0));
  const a = course.route.at(course.start), b = course.route.at(course.finish);
  const pier39 = toLocal(37.8087, -122.4098);
  assert.ok(Math.hypot(a.x - pier39.x, a.z - pier39.z) < 400, 'the grid is by Pier 39');
  assert.ok(Math.hypot(b.x, b.z) < 120, 'the finish is at the Ferry Building clock tower: ' + Math.hypot(b.x, b.z).toFixed(0) + ' m');
  const names = new Set(); for (let s = course.start; s < course.finish; s += 20) names.add(course.route.street(s).name);
  assert.deepEqual([...names], ['Beach St', 'The Embarcadero']);
});

test('one easy drift corner, and no other turn sharper than 30 degrees', () => {
  const corners = [];
  for (let s = course.start + 20; s < course.finish - 20; s += 10) {
    const turn = Math.abs(wrap(course.route.at(s + 25).heading - course.route.at(s - 25).heading));
    if (turn > .5) corners.push(s);
  }
  assert.ok(corners.length > 0, 'a corner');
  assert.ok(corners.every((s) => Math.abs(s - corners[0]) < 80), 'one corner: ' + corners.join(','));
  assert.ok(corners[0] > course.start + 150, 'not on the grid');
});

test('the sights are named where the course passes them, in order', () => {
  for (const s of OPENING_SIGHTS) {
    const p = toLocal(s.lat, s.lon), n = course.route.nearest(p.x, p.z);
    // (Coit Tower waits 150 m after Pier 27, it stands inland)
    assert.ok(Math.abs(n.s - s.s) < (s.id === 'coit-tower' ? 180 : 30), s.id + ' at ' + n.s.toFixed(0) + ', listed ' + s.s);
  }
  assert.ok(OPENING_SIGHTS.every((s, i) => i === 0 || s.s > OPENING_SIGHTS[i - 1].s));
  assert.equal(sightAt(0), null);
  assert.equal(sightAt(OPENING_SIGHTS[2].s)?.id, OPENING_SIGHTS[2].id);
  assert.equal(sightAt(OPENING_SIGHTS.at(-1).s + 500), null);
});

test('the game opens with the race only when the page names no place to start', () => {
  const p = (q) => new URLSearchParams(q);
  assert.equal(openingWanted(p('')), true);
  assert.equal(openingWanted(p('weather=fog&cab=sedan')), true);
  assert.equal(openingWanted(p('view=marina')), false);
  assert.equal(openingWanted(p('sight=coit-tower')), false);
  assert.equal(openingWanted(p('perf')), false);
  assert.equal(openingWanted(p('perf&opening=1')), true);
  assert.equal(openingWanted(p('opening=0')), false);
});

test('first-race tune: a new player finishes in the top three, and the field stays close', () => {
  for (const n of [1, 2, 3]) {
    for (const cruise of [NOVICE.cruise, 33]) {
      const r = runNoviceRace({ world: city.world, course, cells: city.cellsOf.get(course.id), ground: city.ground, seed: seedOf('opening:' + n), driver: { ...NOVICE, cruise } });
      assert.ok(r.player <= 3, 'race ' + n + ' at ' + cruise + ' m/s: ' + r.player + ' ' + JSON.stringify(r.order));
      // (close: the fourth car is in within 12 s of the player)
      const fourth = r.order[3].at;
      assert.ok(fourth !== null && fourth - r.seconds < 12, 'close field ' + fourth + ' vs ' + r.seconds);
    }
  }
});
