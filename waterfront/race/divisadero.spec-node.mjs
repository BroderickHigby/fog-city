// node --test waterfront/race/divisadero.spec-node.mjs — the hill race of the starts (divisadero.mjs): the way down Divisadero St throws
// the car at every crossing, and each landing is on the road, upright, with little speed lost.
import assert from 'node:assert/strict';
import test from 'node:test';
import { loadRaceCity } from './field-table.mjs';
import { START_COURSES, buildCourse } from './courses.mjs';
import { DIVISADERO_JUMPS } from './divisadero.mjs';
import { makeCar } from '../../src/sim/car.ts';
import { carLimits, stepCarBody } from './car-step.mjs';
import { RACE_TUNES } from './tune.mjs';
import { raceAutopilot } from './autopilot.mjs';
import { restingSuspension, wheelSupports } from '../suspension.mjs';
import { upright } from './course.mjs';

const city = await loadRaceCity();
const { world, ground } = city;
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

/** The race taxi towed at v to `tow` m short of metre a, then free at race throttle to metre b. */
function overJump(a, b, v, tow = 120) {
  const DT = 1 / 60, tune = RACE_TUNES.taxi, wheels = ['pavement', 'pavement', 'pavement', 'pavement'], tire = () => 0;
  const road = { grip: 1, drag: 0, dragRight: 0, dragRear: 0, soft: 0, wheels }, r = course.route;
  const s0 = a - tow, p0 = r.at(s0, r.lane(s0));
  let car = { ...makeCar(p0.x, p0.z, p0.heading, ground(p0.x, p0.z)), speed: v }, susp = restingSuspension(wheelSupports(car, tire));
  let s = s0, air = 0, flights = [], walls = 0, edge = -Infinity, before = v, lost = 0, tipped = false;
  for (let t = 0; t < 60 * 45 && s < b; t++) {
    const near = r.nearest(car.x, car.z, s); s = near.s;
    if (s < a) { const k = v / Math.max(1, Math.hypot(car.speed, car.lateral ?? 0)); car = { ...car, speed: car.speed * k, lateral: (car.lateral ?? 0) * k }; }
    const input = raceAutopilot(r, car, near, { lateral: 17, cruise: v, drift: false, boost: false });
    ({ car, suspension: susp } = stepCarBody({ world, car, input: { throttle: input.throttle, steer: input.steer, brake: s < a ? 0 : input.brake, actions: 0 }, suspension: susp,
      limits: carLimits(car, susp, wheels, 0, { manual: true, tune }), roadFeel: road, tireHeight: tire, dt: DT }));
    if (!car.grounded) { air++; before = Math.hypot(car.speed, car.lateral ?? 0); }
    else if (air) { flights.push({ s, t: air / 60 }); lost = Math.max(lost, 1 - Math.hypot(car.speed, car.lateral ?? 0) / before); air = 0; }
    if (car.sinceContact === 0) walls++;
    if (s >= a) { edge = Math.max(edge, Math.abs(near.d) - r.street(s).width / 2); tipped ||= !upright(car); }
  }
  return { flights, longest: Math.max(0, ...flights.map((f) => f.t)), lost, walls, edge, tipped, reached: s >= b };
}

test('five jumps in a row at race pace, each landed on the road, upright, losing little speed', () => {
  for (const v of [30, 37, 45, 53]) {
    const r = overJump(1160, 1980, v), flights = r.flights.filter((f) => f.t > .3);
    assert.ok(r.reached && !r.tipped && r.walls === 0, v + ' m/s: ' + JSON.stringify(r));
    assert.ok(r.edge < 0, 'it stays on the road: ' + r.edge);
    assert.ok(r.lost <= .05, `${v} m/s: ${(r.lost * 100).toFixed(1)}% lost on landing`);
    assert.ok(r.longest <= 1.8, `${v} m/s: ${r.longest.toFixed(2)} s in the air`);
    assert.ok(flights.length >= (v < 35 ? 4 : 5), `${v} m/s: ${flights.length} jumps`);
  }
});
