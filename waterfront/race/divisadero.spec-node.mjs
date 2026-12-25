// node --test waterfront/race/divisadero.spec-node.mjs — the hill race of the starts (divisadero.mjs): the way down Divisadero St throws
// the car at every crossing, and each landing is on the road, upright, with little speed lost.
import assert from 'node:assert/strict';
import test from 'node:test';
import { loadRaceCity } from './field-table.mjs';
import { START_COURSES, buildCourse } from './courses.mjs';
import { DIVISADERO_JUMPS } from './divisadero.mjs';
import { overJump } from './over-jump.mjs';

const city = await loadRaceCity();
const { ground } = city;
const course = buildCourse(city.roads, START_COURSES.find((c) => c.id === 'divisadero'));
const height = (s) => { const p = course.route.at(s); return ground(p.x, p.z); };

test('the race climbs Divisadero St to the ridge at Broadway and comes down to the Marina', () => {
  assert.ok(height(1110) - height(course.start) > 50, 'the climb');
  assert.ok(height(1110) - height(1780) > 85, 'the way down');
  // (every jump is at its own crossing's lip, a block apart)
  DIVISADERO_JUMPS.slice(1).forEach((j, i) => assert.ok(j.s - DIVISADERO_JUMPS[i].s > 90 && j.s - DIVISADERO_JUMPS[i].s < 115));
  assert.equal(course.route.street(1300).name, 'Divisadero St');
  assert.equal(course.route.street(course.finish).name, 'Marina Blvd');
});

test('five jumps in a row at race pace, each landed on the road, upright, losing little speed', () => {
  for (const v of [30, 37, 45, 53]) {
    const r = overJump(city, course, 1160, 1980, v), flights = r.flights.filter((f) => f.t > .3);
    assert.ok(r.reached && !r.tipped && r.walls === 0, v + ' m/s: ' + JSON.stringify(r));
    assert.ok(r.edge < 0, 'it stays on the road: ' + r.edge);
    assert.ok(r.lost <= .05, `${v} m/s: ${(r.lost * 100).toFixed(1)}% lost on landing`);
    assert.ok(r.longest <= 1.8, `${v} m/s: ${r.longest.toFixed(2)} s in the air`);
    assert.ok(flights.length >= (v < 35 ? 4 : 5), `${v} m/s: ${flights.length} jumps`);
  }
});
