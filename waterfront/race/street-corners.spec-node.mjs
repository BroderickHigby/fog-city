// LC_ALL=C node --test waterfront/race/street-corners.spec-node.mjs
// The owner's task board, 2026-12-24, "Cars flip or get boxed in at known street corners". Its tests, in races of 24 cars:
// at each place no flip without a hit and nobody stands longer than 5 s; in the Russian Hill race at least 20 cars finish.
// The rivals drove into the back of slower cars at 100 mph, so nearly every flip had a hit: the flips of a whole race are held too.
import assert from 'node:assert/strict';
import test from 'node:test';
import { PLACES, near, watchCourses } from './street-corners.mjs';
import { COURSES } from './courses.mjs';
import { DAX_DRIVE, MEET, jumpCap, meetCap } from './rival-driver.mjs';
import { STREET_CAR, streetCap, turnsKept } from './meet-traffic.mjs';

/** The most flips in five races of a course: a third of the count of 2026-12-24 (145, 79, 53, 68) or less. */
const MOST = { hills: 45, ggp: 25, wharf: 17, lombard: 22 };
const races = await watchCourses(Object.keys(MOST), [1, 2, 3, 4, 5]);
/** With cars of the street on the wharf course: 13 flips in two races before the rivals braked for them (2026-12-25). */
const withTraffic = await watchCourses(['wharf'], [1, 2], { workers: 2, traffic: 160 });
/** Every course with street traffic (2026-12-25): four races on Castro and Russian Hill had 64 stands over 3 s before the queue rules (rival-driver.mjs STAND, FILE, CREEP). */
const everyCourse = await watchCourses(COURSES.map((c) => c.id), [1], { traffic: 160 });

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
test('the wharf with street traffic: at most half the flips of before, and nobody stands longer than 5 s', () => {
  const flips = withTraffic.flatMap((r) => r.flips);
  assert.ok(flips.length <= 6, `${flips.length} flips in two races`);
  assert.deepEqual(withTraffic.flatMap((r) => r.stands).filter((s) => s.s > 5), []);
});
for (const r of everyCourse) test(`${r.course} with street traffic: at most one flip without a hit, and every rival finishes`, () => {
  assert.ok(r.flips.filter((f) => f.cause === 'none').length <= 1);
  assert.deepEqual(r.lost.filter((s) => s.key !== 'player'), []);
});
// (the goal on the task board is none over 3 s. Not reached yet: 0 to 3 a race are left. This holds what is reached; lower it with each repair)
test('twelve courses with street traffic: at most eight stands over 3 s in all, and none over 10 s', () => {
  const stands = everyCourse.flatMap((r) => r.stands.map((s) => ({ course: r.course, ...s }))).filter((s) => s.s > 3);
  assert.ok(stands.length <= 8 && stands.every((s) => s.s <= 10), JSON.stringify(stands));
});
test('Russian Hill: at least 20 of 24 cars finish', () => {
  for (const r of races.filter((q) => q.course === 'hills')) assert.ok(r.cars === 24 && r.finished >= 20, `race ${r.seed}: ${r.finished} of ${r.cars}`);
});

/** A straight street 11 m wide to the south; the wheels are off the road from metre `lip` for 35 m. */
const street = (lip = Infinity) => ({ at: (s, d = 0) => ({ x: -d, z: s, heading: Math.PI }), street: () => ({ width: 11 }), air: (a, b) => Math.max(0, Math.min(b, lip + 35) - Math.max(a, lip)) });
const other = (s, d, speed, lateral = 0) => ({ s, d, speed, lateral, heading: Math.PI });
test('a rival brakes for a car that drifts into his line, not for one that stays clear of it', () => {
  const cap = (q, lane = 0, route = street()) => meetCap({ s: 0, d: 0 }, { route, cars: [q] }, 50, lane);
  assert.equal(cap(other(60, 4, 10)), Infinity);
  assert.ok(cap(other(60, 4, 10, -4)) < 40, 'it comes into his lane');
  assert.ok(cap(other(25, 0, 10), 5) < 40, 'he can not be past it in time');
  assert.equal(cap(other(120, 0, 10), 5), Infinity, 'he has time to go round');
  assert.equal(cap(other(60, 0, 49)), Infinity, 'as fast as he is');
  assert.ok(cap(other(60, 0, 10), 0, street(20)) < cap(other(60, 0, 10)), 'no brakes in the air');
});
test('a rival of a big field leaves a lip at MEET.jump at most, and brakes for it in time', () => {
  assert.equal(jumpCap({ s: 0 }, { route: street() }, 60), Infinity);
  assert.ok(jumpCap({ s: 100 }, { route: street(100) }, 60) <= MEET.jump + .01);
  const far = jumpCap({ s: 0 }, { route: street(100) }, 60);
  assert.ok(far > MEET.jump && far <= Math.sqrt(MEET.jump ** 2 + 2 * DAX_DRIVE.stopBrake * 100));
});
/** A car of the street at (s, d) that drives `v` m/s along the course (oncoming: under 0) or `side` m/s across it, as the street's circles. */
const streetCar = (s, d, v, side = 0) => [-1, 0, 1].map((a) => ({ x: -d, z: s + a, r: .9, person: false, body: { key: 'a', x: -d, z: s, vx: -side, vz: v, box: { heading: v < 0 ? 0 : side ? -Math.PI / 2 : Math.PI, hl: 2.3, hw: .92 } } }));
const straight = { ...street(), nearest: (x, z) => ({ s: z, d: -x, dist: Math.abs(x) }) };
test('a rival brakes for a car of the street in his lane, not for one beside it or one he has time to go round', () => {
  const cap = (obstacles, lane = 0) => streetCap({ s: 0, d: 0 }, { route: straight, obstacles }, 45, lane, 4);
  assert.equal(cap([]), Infinity);
  assert.ok(cap(streetCar(50, 0, 0)) < 30, 'a standing car');
  assert.ok(cap(streetCar(50, 0, -9)) < cap(streetCar(50, 0, 0)), 'more for an oncoming one');
  assert.ok(cap(streetCar(50, 0, 9)) > cap(streetCar(50, 0, 0)), 'less for one that drives his way');
  assert.equal(cap(streetCar(50, 4, 0)), Infinity, 'beside his lane');
  assert.ok(cap(streetCar(50, 5, 0, -5)) < 40, 'it drives across into his lane');
  assert.equal(cap(streetCar(100, 0, 0), 5), Infinity, 'time to go round');
  assert.ok(cap(streetCar(22, 0, 0), 5) < 40, 'no time to go round');
  assert.equal(cap(streetCar(STREET_CAR.ahead + 30, 0, 0)), Infinity);
  assert.equal(cap([{ x: 0, z: 40, r: .3, person: true }]), Infinity, 'people have their own rule');
});
test('street cars leave the start of the course and its sharp turns', () => {
  // (a right angle at metre 1500)
  const course = { at: (s) => ({ x: Math.max(0, s - 1500), z: -Math.min(s, 1500), heading: s < 1500 ? 0 : Math.PI / 2 }) };
  const [start, turn, ...more] = turnsKept(course, 50, 2500);
  assert.deepEqual(start, [50, 750]);
  assert.ok(turn[0] > 1400 && turn[0] < 1460 && turn[1] > 1540 && turn[1] < 1580, `${turn}`);
  assert.equal(more.length, 0);
  const near = turnsKept({ at: course.at }, 800, 2500);
  assert.ok(near.length === 1 && near[0][0] === 800 && near[0][1] === turn[1], 'on to the end of a turn that begins there');
});
