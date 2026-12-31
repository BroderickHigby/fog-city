// node --test waterfront/race/opening-race.spec-node.mjs — the opening race of each start: its street, its grid, a new player on it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadRaceCity } from './field-table.mjs';
import { COURSES, START_COURSES, buildCourse, courseCells } from './courses.mjs';
import { coursesWith, openingDef } from './opening-race.mjs';
import { gridSlots, openingSlot } from './field.mjs';
import { layoutPickups } from './pickups.mjs';
import { seedOf } from './rival-driver.mjs';
import { runNoviceRace, NOVICE } from '../sticky/novice-race.mjs';
import { DRAWN_STARTS, FERRY_START, OPENING_STARTS } from '../sticky/opening-starts.mjs';
import { OPENING_COURSE } from '../sticky/opening-course.mjs';
import { inStartPack, routeInStart } from '../load-time/start-area.mjs';
import { streetsOfStarts } from '../load-time/start-streets.mjs';
import { routeCurbsOf } from '../world.mjs';
import { fanObstacles, planFans } from './fans.mjs';
import { circleBlocked } from '../../src/sim/world.ts';

const city = await loadRaceCity(), streets = streetsOfStarts(city.roads);
const away = Object.keys(OPENING_STARTS).filter((id) => id !== FERRY_START);

test('the Ferry Building keeps its own opening race; every other start runs a course of its own id', () => {
  assert.equal(openingDef(), OPENING_COURSE);
  assert.equal(coursesWith(FERRY_START), COURSES);
  for (const id of away) {
    const def = openingDef(id);
    assert.ok(def.opening && def.openingAt === id && !def.level, id);
    assert.ok(!COURSES.some((c) => c.id === def.id) && !START_COURSES.some((c) => c.id === def.id), 'its times are not the ladder race\'s');
    assert.deepEqual(coursesWith(id).slice(0, -1), [...COURSES]);
  }
});

test('a start the page draws is a trip to another place, never a loop', () => {
  for (const id of DRAWN_STARTS.filter((other) => other !== FERRY_START)) {
    const course = buildCourse(city.roads, openingDef(id)), a = course.startPose, b = course.route.at(course.finish);
    assert.ok(!course.closed && Math.hypot(b.x - a.x, b.z - a.z) >= .4 * course.length, id);
  }
});

for (const id of away) {
  test(id + ': the grid stands on clear road, and the page loads the streets the race needs', () => {
    const course = buildCourse(city.roads, openingDef(id)), player = openingSlot(course);
    for (const slot of [player, ...gridSlots(course)]) assert.ok(!circleBlocked(city.world, slot.x, slot.z, 1.2), 'a car of the grid stands in a wall');
    const all = [course.route, course.start, course.closed ? course.start + course.lapLength : course.finish], own = streets.get(id);
    assert.deepEqual([routeInStart(...all), Boolean(own)], [!OPENING_STARTS[id].ownStreets, Boolean(OPENING_STARTS[id].ownStreets)]);
    assert.ok(routeInStart(...all, (ix, iz) => inStartPack(ix, iz) || Boolean(own?.(ix, iz))));
    assert.ok(course.length > 1900 && course.length < 6500, 'one to three minutes: ' + course.length);
  });

  test(id + ': people stand along the race and at its line, with cards that fit the street', () => {
    const course = buildCourse(city.roads, openingDef(id)), { segments } = routeCurbsOf(course.route, city.roads, city.world);
    const fans = planFans(course, segments, fanObstacles(course, city.world, []));
    assert.ok(fans.length > 300 && fans.filter((f) => f.s < course.start + 110).length >= 15, 'fans: ' + fans.length);
    assert.ok(fans.some((f) => f.sign) && !fans.some((f) => /FERRY|SEA LIONS/.test(f.sign ?? '')));
  });

  test(id + ': a new player finishes, near the front, and every rival comes in', () => {
    const course = buildCourse(city.roads, openingDef(id)), { rows, gold } = courseCells(course);
    const cells = layoutPickups(course.route, [], { rows, gold, blocked: (x, z) => circleBlocked(city.world, x, z, 1.2) });
    const r = runNoviceRace({ world: city.world, course, cells, ground: city.ground, seed: seedOf('opening:1'), driver: NOVICE });
    assert.ok(r.seconds > 60 && r.seconds < 200, 'seconds: ' + r.seconds);
    assert.ok(r.player <= 5, 'place: ' + r.player);
    assert.ok(r.order.every((o) => o.at !== null), 'no rival is left on the street');
  });
}
