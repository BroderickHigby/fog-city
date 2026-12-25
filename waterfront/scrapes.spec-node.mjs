// LC_ALL=C node --test waterfront/scrapes.spec-node.mjs
// The player's car against walls, house fronts and parked cars (owner, 2026-12-24: "better like scraping"). The task board's
// test: 2 s along a wall from 60 mph, no sudden stop, at least 70% of the speed left.
import assert from 'node:assert/strict';
import test from 'node:test';
import { buildWorld, createRig, startAt, HZ, speedOf } from './physics-eval/rig.mjs';
import { CAR, makeCar, stepCar } from '../src/sim/car.ts';
import { receiveVehicleImpulse, streetVehicles, vehicleBody, vehicleCircles } from './street-vehicles.mjs';

const PARKED = Object.freeze({ throttle: 0, steer: 0, brake: 1, actions: 0 });
const block = (id, x, z0, z1) => ({ id, footprint: [[x, z0], [6, z0], [6, z1], [x, z1]], baseY: 0, topY: 9 });
const world = (buildings) => buildWorld([{ tileId: 'w', buildings, ground: null }]);
const SMOOTH = world([block('wall', 0, -900, 300)]);
/** A row of houses 25 ft wide, their fronts up to 24 cm in or out, with gaps of a foot. */
const HOUSES = world(Array.from({ length: 120 }, (_, i) => block('h' + i, (i * 7 % 3) * .12, -900 + i * 7.6, -900 + i * 7.6 + 7.3)));

/** Into the wall at `deg`, the wheel held toward it, for 2 s after the first touch. */
function along(where, setup, deg, start, cars = []) {
  const rig = createRig({ setup, world: where, car: { ...startAt(start), x: -1.6, heading: deg / 57.2958 } });
  let touched = null, least = Infinity, worst = 0, over = false;
  for (let i = 0; i < 6 * HZ && (touched === null || i - touched < 2 * HZ); i++) {
    const before = speedOf(rig.car), contacts = [];
    const obstacles = cars.flatMap((v) => { const body = vehicleBody(v); return vehicleCircles(v).map((c) => ({ ...c, body })); });
    rig.step({ throttle: .4, steer: .12 }, { obstacles, contacts });
    for (const v of cars) {
      const hit = contacts.find((k) => k.key === v.id);
      if (hit) v.state = receiveVehicleImpulse({ ...v, body: vehicleBody(v) }, hit);
      if (v.state.speed || v.state.lateral || v.state.yawRate) v.state = stepCar(where, v.state, PARKED, [], 1, [], v.model.dimensions);
    }
    const now = speedOf(rig.car);
    if (rig.car.sinceContact === 0) touched ??= i;
    worst = Math.max(worst, before - now); over ||= Boolean(rig.suspension.tumble);
    if (touched !== null) least = Math.min(least, now);
  }
  return { touched, left: least / start, worst: worst * 2.237, over };
}

for (const [name, where] of [['a smooth wall', SMOOTH], ['a row of house fronts', HOUSES]])
  test(`the car slides along ${name} and keeps at least 70% of its speed`, () => {
    for (const setup of ['street', 'race']) for (const deg of [2, 5, 10, 20]) for (const mph of [30, 60, 100]) {
      const r = along(where, setup, deg, mph / 2.237), what = `${setup}, ${deg} degrees, ${mph} mph`;
      assert.ok(r.touched !== null, `${what}: met the wall`);
      assert.ok(r.left >= .7, `${what}: ${(r.left * 100).toFixed(0)}% of the speed left`);
      assert.ok(r.worst < mph * .16, `${what}: lost ${r.worst.toFixed(1)} mph in one tick`);
      assert.ok(!r.over, `${what}: rolled over`);
    }
  });

// (it starts beside the row: nose first into the back of a parked car is a crash, and stays one)
test('the car slides along a row of parked cars', () => {
  const sedan = streetVehicles.find((m) => m.id === 'sedan');
  const row = () => Array.from({ length: 40 }, (_, i) => ({ id: 'p' + i, model: sedan, state: makeCar(.9 + (i % 3) * .1, 10 - i * 6.4, 0) }));
  const empty = world([block('far', 5, -900, 300)]);
  for (const setup of ['street', 'race']) for (const [deg, mph] of [[3, 30], [3, 60], [3, 100], [8, 60], [8, 100]]) {
    const r = along(empty, setup, deg, mph / 2.237, row()), what = `${setup}, ${deg} degrees, ${mph} mph`;
    assert.ok(r.touched !== null && r.left >= .7, `${what}: ${(r.left * 100).toFixed(0)}% of the speed left`);
    assert.ok(!r.over, `${what}: rolled over`);
  }
});

test('a real wall still stops the car: only a corner it catches by less than a quarter of its width is slipped past', () => {
  const end = (over) => world([{ id: 'end', footprint: [[CAR.halfWidth - over, -80], [9, -80], [9, -40], [CAR.halfWidth - over, -40]], baseY: 0, topY: 9 }]);
  const run = (over) => { const rig = createRig({ world: end(over), car: startAt(26.8) }); let least = Infinity; for (let i = 0; i < 3 * HZ; i++) { rig.step({ throttle: .3 }); least = Math.min(least, rig.car.speed); } return least / 26.8; };
  for (const over of [.1, .3, .45]) assert.ok(run(over) > .8, `${over} m: ${run(over).toFixed(2)}`);
  for (const over of [.8, 1.2]) assert.ok(run(over) < .2, `${over} m: ${run(over).toFixed(2)}`);
});
