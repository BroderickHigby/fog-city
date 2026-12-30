// LC_ALL=C node --test waterfront/race/race-traffic.spec-node.mjs
// Race Dax M4 (rest), race plan 2.6: traffic stays on the course in a race (thinned), the start and the
// one-lane pinch are kept clear, and traffic gives way to the racing cars.
import assert from 'node:assert/strict';
import test from 'node:test';
import { makeRoute } from '../route.mjs';
import { clearCourse, leavesForRace, yieldToRacers, courseKeepOut, raceKeepOut, gridKeepOut, clearKeepOut, COURSE_KEEP_OUT, RACE_TRAFFIC } from './race-traffic.mjs';

const north = { start: 36, finish: 5954, north: true };
const cars = Array.from({ length: 200 }, (_, i) => ({ id: 'traffic-' + i }));

test('about half the cars on the course stay in a race; the same half each time', () => {
  const left = cars.filter((v) => leavesForRace(v, { s: 1200, dist: 4 }, north)).length;
  assert.ok(left > 70 && left < 130, 'left ' + left);
  assert.deepEqual(cars.map((v) => leavesForRace(v, { s: 1200, dist: 4 }, north)), cars.map((v) => leavesForRace(v, { s: 1200, dist: 4 }, north)));
});

test('the grid, the first 150 m and the north pinch are clear; far from the course nothing moves', () => {
  for (const s of [north.start - 30, north.start + 100, 2000, 2250]) assert.ok(cars.every((v) => leavesForRace(v, { s, dist: 3 }, north)), 'clear at ' + s);
  assert.ok(cars.every((v) => !leavesForRace(v, { s: 1200, dist: RACE_TRAFFIC.near + 5 }, north)));
  assert.ok(cars.every((v) => !leavesForRace(v, { s: north.finish + 200, dist: 2 }, north)));
  // (on another course there is no pinch)
  assert.ok(cars.some((v) => !leavesForRace(v, { s: 2100, dist: 3 }, { ...north, north: false })));
});

test('a course\'s keep-clear blocks are clear (the wharf course\'s Hyde St block); before and after them about half stay', () => {
  const wharf = { start: 50, finish: 2784, north: false, keep: [[1030, 1200]] };
  for (const s of [1030, 1127, 1200]) assert.ok(cars.every((v) => leavesForRace(v, { s, dist: 3 }, wharf)), 'clear at ' + s);
  for (const s of [1000, 1230]) {
    const left = cars.filter((v) => leavesForRace(v, { s, dist: 3 }, wharf)).length;
    assert.ok(left > 70 && left < 130, `at ${s} m: left ${left}`);
  }
  // (a side street more than 30 m from the course keeps its cars, block or not)
  assert.ok(cars.every((v) => !leavesForRace(v, { s: 1127, dist: RACE_TRAFFIC.near + 1 }, wharf)));
});

test('traffic gives way to the racers: the wrapped update passes them as cars to yield to', () => {
  const seen = [];
  const traffic = { update: (c, p, t, people, others = []) => seen.push(others) };
  yieldToRacers(traffic, () => [{ x: 1, z: 2 }]);
  yieldToRacers(traffic, () => [{ x: 9, z: 9 }]); // (once only)
  traffic.update([], { x: 0, z: 0 }, 5, []);
  assert.deepEqual(seen, [[{ x: 1, z: 2 }]]);
});

// The opening race, a new player's first (first-race polish 2026-12-03): the street is closed.
const opening = { start: 60, finish: 2282, north: false, clear: true };

test('a closed course: every car near it leaves, at any metre from the grid to past the finish', () => {
  for (let s = 0; s <= opening.finish + 60; s += 37) {
    for (const dist of [0, 3, RACE_TRAFFIC.near]) assert.ok(cars.every((v) => leavesForRace(v, { s, dist }, opening)), `clear at ${s} m, ${dist} m off`);
  }
  // (the same metres on a course that is not closed keep about half their cars)
  assert.ok(cars.some((v) => !leavesForRace(v, { s: 1200, dist: 3 }, { ...opening, clear: false })));
});

test('a closed course does not empty the streets beside it or beyond its finish', () => {
  assert.ok(cars.every((v) => !leavesForRace(v, { s: 1200, dist: RACE_TRAFFIC.near + .1 }, opening)), 'a parallel street keeps its cars');
  assert.ok(cars.every((v) => !leavesForRace(v, { s: opening.finish + 61, dist: 0 }, opening)), 'past the finish');
});

/** A straight course along -z with a street `width(s)` m wide. */
const straight = (length, width) => ({
  start: 100, finish: length - 150,
  route: { length, at: (s, d = 0) => ({ x: d, z: -s, heading: 0 }), street: (s) => ({ width: typeof width === 'function' ? width(s) : width }) },
});
const covered = (zones, x, z) => zones.some((k) => Math.hypot(x - k.x, z - k.z) < k.r);

test('the keep-out corridor runs from behind the grid to past the finish, on the centre line, a step apart', () => {
  const K = COURSE_KEEP_OUT, course = straight(3000, 12), zones = courseKeepOut(course);
  assert.equal(zones[0].z, -(course.start - K.back));
  assert.ok(-zones.at(-1).z > course.finish + K.after - K.step && -zones.at(-1).z <= course.finish + K.after);
  assert.ok(zones.every((k) => k.x === 0));
  for (let i = 1; i < zones.length; i++) assert.ok(Math.abs((zones[i - 1].z - zones[i].z) - K.step) < 1e-9);
  assert.equal(zones.length, Math.floor((course.finish + K.after - (course.start - K.back)) / K.step) + 1);
});

test('the corridor covers the whole street, kerb to kerb, at every metre: narrow, wide and changing streets', () => {
  const K = COURSE_KEEP_OUT;
  for (const width of [4, 8, 11.4, 14, 22, 40, (s) => 8 + 12 * (Math.floor(s / 200) % 2)]) {
    const course = straight(2600, width), zones = courseKeepOut(course), w = (s) => course.route.street(s).width;
    for (let s = course.start - K.back; s <= course.finish + K.after - K.step; s += .5) {
      // (where the street changes width between two circles, the narrower of the two is what is promised)
      const half = Math.min(w(s), w(s - K.step), w(s + K.step)) / 2;
      for (const d of [-half, -half / 2, 0, half / 2, half]) assert.ok(covered(zones, d, -s), `${typeof width === 'number' ? width : 'changing'} m street: ${s} m, ${d.toFixed(1)} m off`);
    }
  }
});

test('the corridor stops at the kerb plus its margin: a car parked beyond it stays', () => {
  const K = COURSE_KEEP_OUT;
  for (const width of [14, 22, 40]) {
    const course = straight(2600, width), zones = courseKeepOut(course), reach = width / 2 + K.margin;
    assert.ok(zones.every((k) => Math.abs(k.r - reach) < 1e-9));
    for (let s = course.start; s <= course.finish; s += 3.1) for (const side of [-1, 1]) assert.ok(!covered(zones, side * (reach + .01), -s));
  }
  // (a lane narrower than a car still gets a car's room: the least radius)
  assert.ok(courseKeepOut(straight(2600, 4)).every((k) => k.r === K.min));
});

test('a course that starts or ends near its route\'s ends keeps to the route; a street with no width is taken as two least radii wide', () => {
  const K = COURSE_KEEP_OUT, course = { start: 20, finish: 480, route: { length: 500, at: (s) => ({ x: 0, z: -s }), street: () => null } };
  const zones = courseKeepOut(course);
  assert.equal(zones[0].z, -0);
  assert.ok(-zones.at(-1).z <= 500);
  assert.ok(zones.every((k) => k.r === K.min + K.margin));
  const bare = courseKeepOut({ start: 20, finish: 480, route: { at: (s) => ({ x: 0, z: -s }) } });
  assert.ok(-bare.at(-1).z <= 480 + K.after && bare.every((k) => k.r === K.min + K.margin));
});

test('a big field has its whole course without parked cars, as the opening race; eight cars only their grid and the stretches the course names', () => {
  const course = { ...straight(2600, 11), clear: [[576, 624]] }, slots = Array.from({ length: 24 }, (_, i) => ({ s: 100 + 7 * Math.floor(i / 4) }));
  assert.deepEqual(raceKeepOut(course, slots, true), courseKeepOut(course));
  assert.deepEqual(raceKeepOut({ ...course, opening: true }, slots), courseKeepOut(course));
  const few = raceKeepOut(course, slots.slice(0, 8));
  assert.deepEqual(few, [...gridKeepOut(course, slots.slice(0, 8)), ...clearKeepOut(course)]);
  // (a car in the parked row, 4.4 m off the middle, 400 m on)
  assert.ok(covered(raceKeepOut(course, slots, true), 4.4, -500) && !covered(few, 4.4, -500) && covered(few, 4.4, -700));
});

test('the streets of a closed course are found by the box round it first: the same streets, and nearly no point of the city is measured', () => {
  // (a press on Start race in a city that is ready asks every road point there is: that took 26 ms of an M5 Max of the 150 a press may take)
  const route = makeRoute({ edges: [{ id: 'a', name: 'A', width: 12, points: [[0, 0], [0, -900], [700, -1400], [700, -2400]] }], districts: [] });
  let measured = 0, on = null;
  const spied = { ...route, nearest: (x, z) => { measured++; return route.nearest(x, z); } };
  clearCourse({ vehicles: [], close(ask) { on = ask; } }, new Map(), { x: 0, z: 0 }, { ...opening, opening: true, route: spied }, { all: true });
  let points = 0, closed = 0;
  const look = (x, z) => {
    const is = leavesForRace({}, route.nearest(x, z), opening);
    points++; closed += is;
    assert.equal(on(x, z), is, `${x}, ${z}`);
  };
  for (let x = -9000; x < 2000; x += 47) for (let z = -3000; z < 4000; z += 53) look(x, z);
  assert.ok(measured < points / 10, `${measured} of ${points} points measured`);
  // (and close about the course, to the last metre beside it)
  for (let x = -40; x <= 740; x += 5) for (let z = -2440; z <= 40; z += 5) look(x, z);
  assert.ok(closed > 2000, `${closed} points beside the course`);
  // (a route without its points: each one is measured)
  clearCourse({ vehicles: [], close(ask) { on = ask; } }, new Map(), { x: 0, z: 0 }, { ...opening, opening: true, route: { nearest: spied.nearest } }, { all: true });
  assert.equal(on(0, -300), true);
  assert.equal(on(0, 300), false);
});
