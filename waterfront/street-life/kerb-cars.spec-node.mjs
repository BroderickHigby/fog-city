// The neighborhood kerb cars are bodies (owner, 2026-12-03: "if you hit a car you flip ... the car should
// move too"): struck, they slide on the parking brake, rock and stop; hit hard, the cab shares the blow
// instead of meeting a wall. LC_ALL=C node --test waterfront/street-life/kerb-cars.spec-node.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeCar } from '../../src/sim/car.ts';
import { buildWorld } from '../../src/sim/world.ts';
import { DT } from '../../src/sim/contract.ts';
import { restingSuspension, wheelSupports } from '../suspension.mjs';
import { carLimits, stepCarBody } from '../race/car-step.mjs';
import { findGrip, holdPlace, topHeightAt, vehicleTop } from '../foot-moves/moves.mjs';
import { streetXZ } from '../soma-streets/grade.mjs';
import { fleetDrawLift } from '../vehicle-ground.mjs';
import { clearOfOthers, createKerbCars, KERB_MASS } from './kerb-cars.mjs';

const flat = buildWorld([{ tileId: 'flat', buildings: [], ground: null }]);
const ROAD = { grip: 1, drag: 0, dragRight: 0, dragRear: 0, soft: 0, wheels: ['pavement', 'pavement', 'pavement', 'pavement'] };
const IDLE = { throttle: 0, steer: 0, brake: 0, actions: 0 };
/** A kit kerb car record (plan.mjs planKerb): nose along (sin angle, cos angle). */
const kerbCar = (x, z, angle, type = 'sedan') => ({ x, y: 0, z, angle, half: 2.4, r: 0.9, type, pitch: 0, sx: 1, sy: 1, sz: 1 });
const circles = (kerb, c) => {
  const fx = Math.sin(c.angle), fz = Math.cos(c.angle), along = c.half - c.r, body = kerb.body(c);
  return [-along, 0, along].map((a) => ({ x: c.x + fx * a, z: c.z + fz * a, r: c.r, person: false, body }));
};

/** How far a person's circle is from a kerb car's body box (m; under 0 they overlap). */
const gap = (c, p) => {
  const fx = Math.sin(c.angle), fz = Math.cos(c.angle), dx = p.x - c.x, dz = p.z - c.z;
  const along = Math.max(0, Math.abs(dx * fx + dz * fz) - c.half), across = Math.max(0, Math.abs(dx * fz - dz * fx) - c.r);
  return Math.hypot(along, across) - p.r;
};
/** The cab heading north (-z) at `v` m/s into kerb cars `cars`; `seconds` of it. */
function shove(v, cars, seconds = 5, people = []) {
  const kerb = createKerbCars();
  let car = { ...makeCar(0, 10, 0), speed: v };
  let s = restingSuspension(wheelSupports(car, () => 0));
  let tumbled = false, rocked = 0;
  for (let i = 0; i < seconds * 60; i++) {
    const contacts = [];
    const n = stepCarBody({ world: flat, car, input: IDLE, obstacles: cars.flatMap((c) => circles(kerb, c)), contacts, suspension: s,
      limits: carLimits(car, s, ROAD.wheels, 0, { manual: true }), roadFeel: ROAD, tireHeight: () => 0, dt: DT });
    car = n.car; s = n.suspension;
    tumbled ||= Boolean(s.tumble);
    kerb.hit(contacts);
    kerb.step(flat, DT, () => cars, () => people);
    for (const p of people) for (const c of cars) p.closest = Math.min(p.closest ?? Infinity, gap(c, p));
    for (const c of cars) rocked = Math.max(rocked, Math.abs(c.rock?.roll ?? 0), Math.abs(c.rock?.pitch ?? 0));
  }
  return { kerb, car, tumbled, rocked };
}

test('a kerb car struck broadside slides away, rocks, and comes to rest', () => {
  const c = kerbCar(0, 0, Math.PI / 2);
  const { kerb, rocked } = shove(12, [c]);
  assert.ok(Math.abs(c.z) > 1 && Math.abs(c.z) < 8, 'shoved a few metres north: ' + c.z.toFixed(2));
  assert.ok(Math.abs(c.x) < 0.5, 'along the blow');
  assert.ok(rocked > 0.03, 'it leaned on its springs: ' + rocked.toFixed(3));
  assert.ok(!kerb.moving(), 'at rest again');
  assert.equal(c.rock, null);
});

test('a heavier car moves less than a light one', () => {
  const light = kerbCar(0, 0, Math.PI / 2, 'hatch'), heavy = kerbCar(0, 0, Math.PI / 2, 'van');
  shove(12, [light]); shove(12, [heavy]);
  assert.ok(KERB_MASS.van > KERB_MASS.hatch);
  assert.ok(Math.abs(light.z) > Math.abs(heavy.z) * 1.2, `${light.z.toFixed(2)} vs ${heavy.z.toFixed(2)}`);
});

test('a hard hit on a kerb car shares the blow: the cab does not roll at 25 m/s', () => {
  const c = kerbCar(0, 0, Math.PI / 2);
  const { tumbled } = shove(25, [c], 3);
  assert.equal(tumbled, false);
  assert.ok(Math.abs(c.z) > 6, 'the struck car went a long way: ' + c.z.toFixed(2));
});

test('a shoved car shoves the next one along the kerb', () => {
  // Two cars nose to tail along the cab's path (facing north), 5.4 m apart: the cab rear-ends the first.
  const a = kerbCar(0, 0, Math.PI), b = kerbCar(0, -5.4, Math.PI);
  shove(14, [a, b]);
  assert.ok(b.z < -5.4 - 0.5, 'the second car was pushed on: ' + b.z.toFixed(2));
  assert.ok(a.z > b.z + 4.5, 'they did not pass through each other');
});

test('an untouched kerb car never moves', () => {
  const c = kerbCar(6, 0, 0);
  const { kerb } = shove(10, [c], 2);
  assert.deepEqual([c.x, c.z, c.angle], [6, 0, 0]);
  assert.equal(kerb.moving(), false);
});

test('a shoved kerb car stops short of a person on the sidewalk and never touches them', () => {
  // Struck broadside at 20 m/s, it would slide ~9 m north; someone stands 3 m beyond it.
  const c = kerbCar(0, 0, Math.PI / 2), person = { x: 0, z: -4, r: 0.3, person: true };
  shove(20, [c], 5, [person]);
  assert.ok(Math.abs(c.z) > 0.5, 'it was still shoved: ' + c.z.toFixed(2));
  assert.ok(person.closest > 0.3, 'kept clear by ' + person.closest.toFixed(2) + ' m');
});

test('the walker stands and grips at the drawn roof as a kerb car crosses Third Street', async () => {
  const { kerbCar: usable } = await import('./kerb-cars.mjs');
  const c = kerbCar(0, 0, Math.PI);
  const body = usable(c).body;
  for (const [x, z] of [[0, 0], streetXZ(32, 0), streetXZ(0, 0)]) {
    c.x = x; c.z = z;
    const { state, heading } = usable(c);
    const top = vehicleTop(body.kind, body.box.hl, body.box.hw, body.height);
    const pose = { x, y: body.y, z, heading }, roof = c.y + fleetDrawLift(x, z) + 1.48;
    const hold = findGrip([{ key: body.key, pose, top }], x + top.hw + .3, z, c.y);
    assert.equal(topHeightAt(top, pose, x, z), roof);
    assert.equal(holdPlace(hold, pose).grip.y, roof);
    assert.equal(state.y, c.y);
  }
});

test('the car the walker uses follows a shoved kerb car: its pose, its body and its speed', async () => {
  const { kerbCar: usable, kerbHeading } = await import('./kerb-cars.mjs');
  const c = { ...kerbCar(0, 0, Math.PI / 2), id: 'e1/L/0', color: [1, 1, 1] };
  const k = usable(c), body = k.body;
  assert.deepEqual([k.x, k.z, k.speed, k.key], [0, 0, 0, 'kerb:e1/L/0']);
  // Mid-slide: the same descriptor, where the car is now, and it says it is moving.
  const kerb = createKerbCars();
  let car = { ...makeCar(0, 10, 0), speed: 14 }, s = restingSuspension(wheelSupports(car, () => 0)), fastest = 0;
  for (let i = 0; i < 300; i++) {
    const contacts = [];
    const n = stepCarBody({ world: flat, car, input: IDLE, obstacles: circles(kerb, c), contacts, suspension: s,
      limits: carLimits(car, s, ROAD.wheels, 0, { manual: true }), roadFeel: ROAD, tireHeight: () => 0, dt: DT });
    car = n.car; s = n.suspension;
    kerb.hit(contacts); kerb.step(flat, DT, () => [c], () => []);
    assert.equal(body.y, c.y + fleetDrawLift(c.x, c.z));
    assert.equal(kerb.body(c).y, c.y);
    const now = usable(c);
    assert.equal(now.state.y, c.y);
    assert.equal(now, k);
    assert.deepEqual([now.x, now.z, now.state.x, now.state.z, now.body.x, now.body.z], [c.x, c.z, c.x, c.z, c.x, c.z]);
    assert.equal(now.heading, kerbHeading(c.angle));
    assert.equal(now.body.box.heading, now.heading);
    fastest = Math.max(fastest, now.speed);
  }
  assert.ok(Math.abs(c.z) > 1, 'it was shoved: ' + c.z.toFixed(2));
  assert.ok(fastest > 1, 'and read as moving on the way: ' + fastest.toFixed(2));
  assert.ok(!kerb.moving() && usable(c).speed < 0.05, 'at rest it can be taken again');
  assert.equal(usable(c).body, body);
  // The two names stay apart: the cab's body is 'kerb-N', the player's car 'kerb:<plan id>'.
  assert.notEqual(kerb.body(c).key, k.key);
  // Dropped (taken, or its tile unloaded), a blow naming it does nothing.
  const key = kerb.body(c).key, at = [c.x, c.z];
  kerb.drop(c);
  assert.deepEqual(kerb.hit([{ key, x: c.x, z: c.z + 1, nx: 0, nz: -1, speed: 9 }]), []);
  assert.deepEqual([c.x, c.z], at);
});

test('at the edge of two tiles no two curb cars stand in one place', () => {
  // (Mission, 2026-12-24: the last car of one tile's row and the first of the next, 1.9 m into each other)
  const stands = [kerbCar(0, 0, 0), kerbCar(0, -5.6, 0)], planned = [kerbCar(0.1, 1.2, 0, 'suv'), kerbCar(0, 5.6, 0), kerbCar(2.1, 0, Math.PI)];
  assert.deepEqual(clearOfOthers(planned, () => stands), planned.slice(1), 'only the car inside another one goes');
  assert.deepEqual(clearOfOthers(planned, () => []), planned);
});
