import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { bake, loadCity, raceRoute, CARS, PLAYER_SLOT } from '../../../scripts/assets/phone-route.mjs';
import { middleLine } from '../../../scripts/assets/phone-bay-street.mjs';
import { makeRoute } from '../../route.mjs';
import { finder } from '../looks/road-shape.mjs';
import { readPhoneRace, FILES } from './read.mjs';
import { groundWater, circleBlocked, circleBlockedBand } from '../../../src/sim/world.ts';
import { wallsNear } from '../../../src/sim/boundary.ts';
import { propsNear } from '../../../src/sim/props.ts';
import { roadGround } from '../../crossings/streets.mjs';
import { waterfrontCurbs } from '../../world.mjs';
import { buildCourse } from '../../race/courses.mjs';
import { gridSlots } from '../../race/field.mjs';
import { OPENING_COURSE } from '../../sticky/opening-course.mjs';

// The small phone game's files beside the city the full game builds.
const file = name => readFileSync(new URL(name, import.meta.url));
const [pack, boundary, street, race] = FILES.map((name, i) => i ? JSON.parse(file(name)) : new Uint8Array(file(name)));
const small = readPhoneRace({ pack, boundary, street, race });
const city = await loadCity();
const course = buildCourse(city.roads, OPENING_COURSE);
// Bay Street has its real width here: its line, its left curb and what stands there differ from the full game (phone-bay-street.mjs).
const near = finder(race), onBay = (x, z, reach = 0) => { for (const a of [-reach, 0, reach]) for (const b of [-reach, 0, reach]) if (near(x + a, z + b)?.s > 2835 && near(x + a, z + b).s < 3910) return true; return false; };

/** Points beside the race's street, `step` m along it and from -reach to +reach m across. */
function* beside(step, reach, across) {
  for (let s = 0; s <= course.route.length; s += step)
    for (let o = -reach; o <= reach; o += across) { const p = course.route.at(s, o); yield [p.x, p.z]; }
}

test('the committed files are what the city gives now', async () => {
  for (const [name, bytes] of await bake(city))
    assert.ok(file(name).equals(bytes), name + ' is old: run node scripts/assets/phone-route.mjs');
});

test('the ground is the finished ground, to half a centimetre', () => {
  let most = 0;
  for (const [x, z] of beside(3, 120, 3)) most = Math.max(most, Math.abs(roadGround(small.world, x, z) - roadGround(city.world, x, z)));
  assert.ok(most < .0051, 'off by ' + most);
});

test('the same water, buildings and shore beside the street', () => {
  // (corners are rounded to a centimetre, so a touch may differ within 2 cm)
  const near = .02, r = 1.2;
  for (const [x, z] of beside(5, 120, 4)) {
    const at = x.toFixed(1) + ', ' + z.toFixed(1);
    assert.equal(groundWater(small.world, x, z), groundWater(city.world, x, z), 'water at ' + at);
    for (const blocked of [(w, q) => circleBlocked(w, x, z, q), (w, q) => circleBlockedBand(w, x, z, q, roadGround(city.world, x, z) + .3, roadGround(city.world, x, z) + 1.5)]) {
      if (blocked(city.world, r - near)) assert.ok(blocked(small.world, r), 'a wall is missing at ' + at);
      if (blocked(small.world, r - near)) assert.ok(blocked(city.world, r), 'a wall too many at ' + at);
    }
    const walls = world => wallsNear(world.walls, x, z, 5).map(k => world.walls.segments[k]);
    assert.deepEqual(walls(small.world), walls(city.world), 'shore at ' + at);
  }
});

test('the same props and curbs beside the street', () => {
  for (const [x, z] of beside(40, 100, 50)) if (!onBay(x, z, 30)) assert.deepEqual(propsNear(small.world, x, z, 30), propsNear(city.world, x, z, 30));
  const full = waterfrontCurbs(city.route, city.roads, city.world).routeCurbs;
  let most = 0;
  for (const [x, z] of beside(1.7, 14, .7)) if (!onBay(x, z)) most = Math.max(most, Math.abs(small.curbs.contact(x, z) - full.contact(x, z)));
  assert.ok(most < .005, 'curb contact off by ' + most);
});

test('the race is the opening race', () => {
  const route = makeRoute({ ...race.itinerary, edges: middleLine(raceRoute(city.roads, () => 0).itinerary.edges) }), later = route.length - course.route.length;
  assert.equal(small.route.length, route.length);
  for (let s = 0; s <= route.length; s += 7) {
    assert.deepEqual(small.route.at(s, 2), route.at(s, 2));
    assert.equal(small.route.lane(s), route.lane(s));
    assert.equal(small.route.street(s).width, route.street(s).width);
  }
  assert.deepEqual([race.start.s, race.finish.s, race.raceMetres, race.gates], [course.start, course.finish + later, course.finish + later - course.start, [...course.gates]]);
  assert.equal(race.grid.length, CARS);
  gridSlots(course, CARS).forEach((slot, i) => {
    assert.ok(Math.hypot(slot.x - race.grid[i].x, slot.z - race.grid[i].z) < .001);
    assert.equal(circleBlocked(small.world, slot.x, slot.z, 1), false);
  });
  assert.equal(race.playerSlot, PLAYER_SLOT);
  race.points.forEach(([x, z, y, , left, right], i) => {
    const s = Math.min(i * race.step, race.length), p = route.at(s);
    assert.ok(Math.hypot(p.x - x, p.z - z) < .001);
    assert.ok(Math.abs(roadGround(small.world, p.x, p.z) - y) < .001);
    assert.equal(left, right);
  });
  assert.ok(Math.abs((race.points.length - 1) * race.step - race.length) < race.step);
});
