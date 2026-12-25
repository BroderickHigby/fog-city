// node --test waterfront/race/california.spec-node.mjs — the races of 2026-12-25: California Street, Market Street, and the hill
// race down Fillmore Street. The tests on the task board, written before the courses.
import assert from 'node:assert/strict';
import test from 'node:test';
import { loadRaceCity } from './field-table.mjs';
import { COURSES, START_COURSES, buildCourse } from './courses.mjs';
import { CALIFORNIA_GRADE, CALIFORNIA_JUMPS } from './california.mjs';
import { FILLMORE_JUMPS } from './fillmore.mjs';
import { overJump } from './over-jump.mjs';
import { CAL_CREST } from '../california-jump/crest.mjs';
import { COURSES as board } from '../../server/leaderboard/courses.mjs';

const city = await loadRaceCity(), { ground } = city;
const built = (id) => buildCourse(city.roads, [...COURSES, ...START_COURSES].find((c) => c.id === id));
const california = built('california'), market = built('market'), fillmore = built('fillmore');
const height = (c, s) => { const p = c.route.at(s); return ground(p.x, p.z); };
const feet = (m) => m / .3048;

test('California Street: on its own street from start to finish, over Nob Hill, and 250 feet down to the bay', () => {
  assert.ok(california.route.streets.every((st) => st.name === 'California St'));
  assert.ok(feet(height(california, 1760) - height(california, california.finish)) >= 250);
  assert.ok(height(california, 1760) - height(california, 1173) > 35, 'the climb from Polk St');
  // (the cable car jump at Powell St keeps its own shape)
  assert.deepEqual(CALIFORNIA_GRADE.tables.find(([s]) => s === 2200).slice(1), [...CAL_CREST.table]);
});

test('Market Street: from the foot of Twin Peaks 300 feet down to the Ferry Building, straight over every junction', () => {
  const r = market.route, end = r.at(market.finish), wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
  assert.ok(r.streets.every((st) => st.name === 'Market St'));
  assert.ok(feet(height(market, market.start) - height(market, market.finish)) >= 300);
  // (the clock tower, the origin of the game's map, stands within 6 degrees of straight ahead)
  assert.ok(Math.hypot(end.x, end.z) < 400);
  assert.ok(Math.abs(wrap(Math.atan2(-end.x, end.z) - end.heading)) < .11, 'the clock tower is straight ahead');
  // (both carriageways share one node at each cross street: the course does not swerve to it)
  for (let s = 2400; s < market.finish; s += 5) assert.ok(Math.abs(wrap(r.at(s + 10).heading - r.at(s).heading)) < .1, 'a swerve at metre ' + s);
});

test('both stand in the race menu with a level, and on the leaderboard', () => {
  for (const c of [california, market]) {
    assert.ok(c.level > 0 && COURSES.some((d) => d.id === c.id));
    assert.equal(board[c.id].name, c.name);
    assert.ok(c.length / 70 * 1000 > board[c.id].floorMs);
  }
});

/** The jumps from metre a to b at each speed: on the road, upright, off the walls, at most `lost` of the speed gone,
 * and `least` flights of .7 s or more at 100 mph. */
function jumps(course, a, b, lost, least) {
  for (const v of [30, 37, 45, 53]) {
    const r = overJump(city, course, a, b, v), long = r.flights.filter((f) => f.t >= .7);
    assert.ok(r.reached && !r.tipped && r.walls === 0, v + ' m/s: ' + JSON.stringify(r));
    assert.ok(r.edge < 0, 'it stays on the road: ' + r.edge);
    assert.ok(r.lost <= lost, `${v} m/s: ${(r.lost * 100).toFixed(1)}% lost on landing`);
    assert.ok(r.longest <= 2, `${v} m/s: ${r.longest.toFixed(2)} s in the air`);
    if (v >= 45) assert.ok(long.length >= least, `${v} m/s: ${long.length} long jumps`);
  }
}

test('California Street throws the car on both hills, and every landing is clean', () => {
  assert.ok(CALIFORNIA_JUMPS.length >= 4);
  jumps(california, 740, 1100, .05, 1);
  jumps(california, 2045, 2760, .05, 3);
});

test('Fillmore Street throws the car over the edge at Broadway and at the crossings below it', () => {
  assert.equal(FILLMORE_JUMPS.length, 4);
  jumps(fillmore, 1650, 2140, .055, 3);
});
