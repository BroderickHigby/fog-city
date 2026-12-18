// LC_ALL=C node --test waterfront/race/chase-run.spec-node.mjs
// Race Dax M6: the Presidio chase on the real roads, both cars driven (race plan 5, "chase bots
// (catch and escape)"). The route runs from the Marina Green line through the Presidio gate along
// Mason St and Marine Dr to Fort Point; a fast hunter catches Dax, a slow one loses him; a fast
// runner makes Fort Point, a slow one is caught. Dax never resets on the way.
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import { prepareWorld } from '../world.mjs';
import { finishMetre } from './course.mjs';
import { buildChaseCourse, CHASE_STOPS, chaseBarrier } from './chase-course.mjs';
import { carLimits, stepCarBody } from './car-step.mjs';
import { RACE_TUNES } from './tune.mjs';
import { makeCar } from '../../src/sim/car.ts';
import { restingSuspension, wheelSupports } from '../suspension.mjs';
import { runChase } from './chase-run.mjs';
import { CHASE } from './chase.mjs';
import { createDax, stepDax } from './rival-driver.mjs';
import { trafficAhead } from './race-traffic.mjs';
import { streetVehicles, vehicleCircles, vehicleBody } from '../street-vehicles.mjs';
import { COURSE } from './course.mjs';
import { roadGround } from '../crossings/streets.mjs';

const read = (f) => fs.readFileSync(new URL('../../public/tiles/sf/' + f, import.meta.url));
const { world, route, roads } = prepareWorld(read('world.colliders.bin'), JSON.parse(read('roads.json')), JSON.parse(read('boundary.json')));
const course = buildChaseCourse(roads, finishMetre(route));
const ground = (x, z) => roadGround(world, x, z);

test('the chase route: Marina Green to Fort Point, about 3.2 km, on the north route as far as Crissy Field', () => {
  assert.ok(course.length > 3000 && course.length < 3400, 'length ' + course.length.toFixed(0));
  for (const s of [course.startS, course.startS + 500, 7000]) {
    const a = course.route.at(s), b = route.at(s);
    assert.ok(Math.hypot(a.x - b.x, a.z - b.z) < .01, 'the same road at ' + s);
  }
  const names = course.districts.map((d) => d.name);
  for (const n of ['Marina Green', 'Presidio · Marina Gate', 'Crissy Field', 'Marine Dr', 'Fort Point']) assert.ok(names.includes(n), n);
  assert.equal(CHASE_STOPS.at(-1)[0], 'n51483000');
  // (Fort Point: the gate on Marine Dr short of the fort, the barrier within 60 m of the fort, below the bridge's south end)
  const end = chaseBarrier(course).right;
  assert.ok(Math.hypot(end.x + 7345, end.z + 1676) < 60, JSON.stringify(end));
  assert.ok(course.route.length - course.endS >= 90);
});

const runs = [
  { won: true, cruise: 60, want: 'caught', cents: CHASE.bonusCents },
  { won: true, cruise: 24, want: 'escaped', cents: 0 },
  { won: false, cruise: 60, want: 'escaped', cents: CHASE.refundCents },
  { won: false, cruise: 28, want: 'caught', cents: 0 },
];
for (const r0 of runs) {
  test((r0.won ? 'hunting' : 'running') + ' at ' + r0.cruise + ' m/s: ' + r0.want, () => {
    const r = runChase({ world, course, won: r0.won, cruise: r0.cruise, seed: 4, ground });
    assert.equal(r.outcome, r0.want, JSON.stringify(r.events.slice(0, 12)));
    assert.equal(r.cents, r0.cents);
    assert.equal(r.resets, 0, 'Dax never resets in the chase');
    assert.ok(r.at < CHASE.limitS + CHASE.stagedS + .1);
  });
}

test('the Fort Point barrier spans Marine Dr past the gate: a car coasting at 25 m/s stops at it, short of the rocks; braking from the gate at 40 m/s stops before it', () => {
  const b = chaseBarrier(course);
  const half = course.route.street(b.s).width / 2;
  assert.ok(Math.hypot(b.left.x - b.right.x, b.left.z - b.right.z) > 2 * half + 1, 'kerb to kerb and past');
  assert.ok(b.s < course.route.length, 'before the end of the road');
  for (const lane of [-2.5, 0, 2.5]) {
    const p = course.route.at(chaseBarrier(course).s - 25, lane);
    let car = { ...makeCar(p.x, p.z, p.heading, ground(p.x, p.z)), speed: 25 };
    let susp = restingSuspension(wheelSupports(car, () => 0));
    const road = { grip: 1, drag: 0, dragRight: 0, dragRear: 0, soft: 0, wheels: ['pavement', 'pavement', 'pavement', 'pavement'] };
    let most = 0;
    for (let i = 0; i < 60 * 6; i++) {
      const next = stepCarBody({ world, car, input: { throttle: 0, steer: 0, brake: 0, actions: 0 }, obstacles: b.posts, contacts: [], suspension: susp,
        limits: carLimits(car, susp, road.wheels, 0, { manual: true, tune: RACE_TUNES.taxi }), roadFeel: road, tireHeight: () => 0, dt: 1 / 60 });
      car = next.car; susp = next.suspension;
      most = Math.max(most, course.route.nearest(car.x, car.z, course.endS).s);
    }
    assert.ok(most < b.s + 2.5, 'lane ' + lane + ': got to ' + most.toFixed(1) + ', barrier at ' + b.s.toFixed(1));
  }
  // (the runner through the gate at 40 m/s with the brakes held, as story.js holds them: stops short of the barrier)
  const p = course.route.at(course.endS, 0);
  let car = { ...makeCar(p.x, p.z, p.heading, ground(p.x, p.z)), speed: 40 };
  let susp = restingSuspension(wheelSupports(car, () => 0));
  const road = { grip: 1, drag: 0, dragRight: 0, dragRear: 0, soft: 0, wheels: ['pavement', 'pavement', 'pavement', 'pavement'] };
  for (let i = 0; i < 60 * 6; i++) {
    const next = stepCarBody({ world, car, input: { throttle: 0, steer: 0, brake: 1, actions: 0 }, obstacles: b.posts, contacts: [], suspension: susp,
      limits: carLimits(car, susp, road.wheels, 0, { manual: true, tune: RACE_TUNES.taxi }), roadFeel: road, tireHeight: () => 0, dt: 1 / 60 });
    car = next.car; susp = next.suspension;
    assert.ok(car.sinceContact !== 0 || i === 0, 'no contact with the barrier at tick ' + i);
  }
  assert.ok(Math.abs(car.speed) < .3 && course.route.nearest(car.x, car.z, course.endS).s < b.s - 2, 'stopped at ' + course.route.nearest(car.x, car.z, course.endS).s.toFixed(1));
});

test('traffic on the course: Dax at race speed meets a slow car in his lane on Mason St and goes round it, no contact', () => {
  const r = course.route, targetOffset = (s) => r.lane(s) - (r.street(s).oneway ? COURSE.slot : 2.4);
  const s0 = 6450;
  let d = createDax(r, { s: s0, offset: targetOffset(s0), seed: 3, ground });
  d = { ...d, car: { ...d.car, speed: 40 }, prev: { ...d.car, speed: 40 }, nextMistake: Infinity };
  const q = r.at(s0 + 150, targetOffset(s0 + 150));
  const v = { id: 'traffic-test', taken: false, model: streetVehicles[0], state: { ...makeCar(q.x, q.z, q.heading, 0), speed: 8, lateral: 0 } };
  let hits = 0, passed = false;
  for (let i = 0; i < 60 * 12; i++) {
    const pt = { x: d.car.x, z: d.car.z };
    const near = Math.hypot(v.state.x - pt.x, v.state.z - pt.z) < 13 ? vehicleCircles(v).map((c) => ({ ...c, body: vehicleBody(v) })) : [];
    const res = stepDax(d, { route: r, world, dt: 1 / 60, racing: true, pace: 1, finish: course.endS, leadS: 0, player: null, people: [], targetOffset, cells: [], ground,
      obstacles: [...near, ...trafficAhead([v], pt)], gates: [] });
    d = res.dax;
    hits += (res.contacts ?? []).filter((k) => k.key === 'traffic-test').length;
    if (d.car.sinceContact === 0) hits++;
    // (the traffic car drives on along its lane)
    const s = r.nearest(v.state.x, v.state.z).s + 8 / 60, p = r.at(s, targetOffset(s));
    v.state = { ...v.state, x: p.x, z: p.z, heading: p.heading };
    if (d.progress.best > s + 20) { passed = true; break; }
  }
  assert.ok(passed, 'he got past it');
  assert.equal(hits, 0, 'no contact');
});
