// node --test waterfront/race/start-jumps.spec-node.mjs — every hill race of the starts throws a car at least twice for 0.7 s or more
// at 93 mph (issue 483), and the jumps of the Twin Peaks and Chinatown races land on the road, upright, at every race speed.
import assert from 'node:assert/strict';
import test from 'node:test';
import { loadRaceCity } from './field-table.mjs';
import { buildCourse } from './courses.mjs';
import { openingDef } from './opening-race.mjs';
import { overJump } from './over-jump.mjs';

const city = await loadRaceCity();
const courseOf = (id) => buildCourse(city.roads, openingDef(id));
/** Seconds in the air past one lip at v m/s, and how it landed. */
const jump = (course, j, v) => {
  const r = overJump(city, course, j.s - 14, j.s + 95, v, 100);
  return { ...r, longest: Math.max(0, ...r.flights.filter((f) => f.s > j.s - 5).map((f) => f.t)) };
};
const MPH_93 = 41.6;

for (const id of ['divisadero', 'fillmore', 'california', 'twin-peaks', 'chinatown']) {
  test(`${id}: at least two jumps of 0.7 s at 93 mph`, () => {
    const course = courseOf(id), times = course.jumps.map((j) => jump(course, j, MPH_93).longest);
    assert.ok(times.filter((t) => t >= .7).length >= 2, times.map((t) => t.toFixed(2)).join(' '));
  });
}

for (const id of ['twin-peaks', 'chinatown']) {
  // (a street that is laid level must keep the race's raised places: ../road-level/keeps.mjs)
  test(`${id}: no jump of it lies flat, each throws a car for 0.7 s at 93 mph`, () => {
    const course = courseOf(id), flat = course.jumps.map((j) => [j.name, +jump(course, j, MPH_93).longest.toFixed(2)]).filter(([, t]) => t < .7);
    assert.deepEqual(flat, []);
  });

  test(`${id}: every jump lands on the road, upright, losing little speed`, () => {
    const course = courseOf(id);
    for (const j of course.jumps) for (const v of [30, 37, MPH_93, 45]) {
      const r = jump(course, j, v), what = `${j.name} at ${v} m/s: ${JSON.stringify(r)}`;
      assert.ok(r.reached && !r.tipped && r.walls === 0, what);
      assert.ok(r.edge < 0, 'on the road, ' + what);
      assert.ok(r.lost <= .05 && r.longest <= 1.8, what);
    }
  });
}
