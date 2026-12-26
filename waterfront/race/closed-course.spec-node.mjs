// LC_ALL=C node --test waterfront/race/closed-course.spec-node.mjs
// The first race of every start runs on a closed street (race-traffic.mjs clearCourse, traffic.mjs close): the whole way, at
// the pace of a new player and of a quick one, no street car is on the road ahead. (Dec 25, 2026: a van that had turned onto
// Lincoln Boulevard in plain view, where a race takes no car away, held a robot player up for 40 s, from 6th place to 18th.)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { prepareStreetDetail, prepareWorld } from '../world.mjs';
import { makeIntersections } from '../intersections.mjs';
import { createTraffic } from '../traffic.mjs';
import { buildCourse } from './courses.mjs';
import { openingDef } from './opening-race.mjs';
import { clearCourse } from './race-traffic.mjs';
import { DRAWN_STARTS } from '../sticky/opening-starts.mjs';

const read = (f) => fs.readFileSync(new URL('../../public/tiles/sf/' + f, import.meta.url));
const file = (n) => JSON.parse(read(n + '.json'));
const { route, world, roads } = prepareWorld(read('world.colliders.bin'), file('roads'), file('boundary'));
const { furniture, markings } = prepareStreetDetail({ furniture: file('street-furniture'), markings: file('street-markings'), signs: file('street-signs') });
const intersections = makeIntersections(roads, file('signals'), markings, furniture);
const AHEAD_M = 200;

/** A drive down the course at `speed` m/s, as race/index.js does it. The street cars on the road ahead of it, and how many were in sight elsewhere. */
function drive(course, speed) {
  const traffic = createTraffic(world, route, roads, intersections), hidden = new Map(), racers = [{ x: 0, z: 0 }];
  const onRoad = new Map();
  let tick = 0, s = course.start, beside = 0;
  const step = (pace) => {
    const p = { ...course.route.at(s), y: 0, speed: pace }, fx = Math.sin(p.heading), fz = -Math.cos(p.heading);
    traffic.nearby(p);
    traffic.update([], p, tick++, [], racers, undefined, { x: p.x - 7 * fx, z: p.z - 7 * fz, fx, fz });
    return p;
  };
  // (the street lives for 20 s, then the course is cleared and the field stands on the grid for 6 s)
  let p;
  while (tick < 1200) p = step(0);
  clearCourse(traffic, hidden, p, course, { all: true });
  while (tick < 1560) p = step(0);
  while (s < course.finish) {
    s += speed / 60;
    p = step(speed);
    if (tick % 30 === 0) clearCourse(traffic, hidden, p, course);
    if (tick % 6) continue;
    for (const v of traffic.vehicles) {
      if (v.gone || hidden.has(v) || !v.active) continue;
      const at = course.route.nearest(v.state.x, v.state.z);
      if (at.dist < course.route.street(at.s).width / 2 && at.s > s && at.s < Math.min(s + AHEAD_M, course.finish)) onRoad.set(v.id, Math.round(at.s));
      else if (at.dist > 30) beside++;
    }
  }
  return { traffic, hidden, onRoad, beside };
}

let besides = 0;
for (const id of DRAWN_STARTS) {
  test(id + ': no street car on the road ahead in the first race', () => {
    const course = buildCourse(roads, openingDef(id));
    for (const speed of [24, 38]) {
      const { onRoad, beside } = drive(course, speed);
      besides += beside;
      assert.deepEqual([...onRoad], [], `at ${speed} m/s, [car, metre]`);
    }
  });
}

test('the streets beside a closed course keep their traffic', () => assert.ok(besides > 1000, `${besides} looks at a car beside the course`));

test('a street that opens again gets its cars back', () => {
  const course = buildCourse(roads, openingDef('divisadero')), traffic = createTraffic(world, route, roads, intersections);
  const spot = { ...course.route.at(1400), y: 0, speed: 0 }, on = (x, z) => course.route.nearest(x, z).dist < 30;
  const seen = (seconds, from) => {
    let n = 0;
    for (let tick = from; tick < from + seconds * 60; tick++) {
      traffic.nearby(spot);
      traffic.update([], spot, tick);
      if (tick % 60 === 0) n += traffic.vehicles.filter((v) => v.active && on(v.state.x, v.state.z)).length;
    }
    return n;
  };
  traffic.close(on);
  assert.equal(seen(90, 0), 0, 'closed');
  traffic.open();
  assert.ok(seen(90, 5400) > 10, 'open again');
});
