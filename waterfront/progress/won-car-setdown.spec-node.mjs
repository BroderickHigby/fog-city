// "Park it by your taxi": the spot is checked again after the car's view loads (won-car.mjs
// setDownWhenFree), and the taxi counts as something in the way.
import assert from 'node:assert/strict';
import test from 'node:test';
import { planWonCar, setDownWhenFree } from './won-car.mjs';
import { CARS } from './catalog.mjs';
import { sportsVehicles, streetVehicles, vehicleCircles } from '../street-vehicles.mjs';
import { carCircles, makeCar } from '../../src/sim/car.ts';

const models = [...sportsVehicles, ...streetVehicles];
const item = CARS.find((c) => c.id === 'wes-pickup');
const place = (x, z, heading) => makeCar(x, z, heading, 0);
const touches = (model, state, others) =>
  vehicleCircles({ model, state }).some((c) => others.some((o) => Math.hypot(o.x - c.x, o.z - c.z) < c.r + o.r));

test('the taxi driven into the planned spot while the view loads: the car is not set down', async () => {
  let taxi = makeCar(100, 200, 0, 0);
  const blocked = (model, state) => touches(model, state, carCircles(taxi));
  const plan = planWonCar(item, models, taxi, place, blocked);
  assert.equal(plan.where, 'behind');
  let shown = 0;
  const ok = await setDownWhenFree(plan.record, {
    inUse: () => false,
    blocked,
    load: async () => { taxi = makeCar(plan.record.state.x, plan.record.state.z, 0, 0); return 'view'; },
    show: () => { shown += 1; },
  });
  assert.equal(ok, false, 'the car was set down on top of the taxi');
  assert.equal(shown, 0);
});

test('the spot still free after the load: the car is set down with its view', async () => {
  const taxi = makeCar(100, 200, 0, 0);
  const blocked = (model, state) => touches(model, state, carCircles(taxi));
  const plan = planWonCar(item, models, taxi, place, blocked);
  const seen = [];
  const ok = await setDownWhenFree(plan.record, { inUse: () => false, blocked, load: async () => 'view', show: (v) => seen.push(v) });
  assert.equal(ok, true);
  assert.deepEqual(seen, ['view']);
});

test('the player gets in the car while its view loads: the car is not set down', async () => {
  let inside = false, loads = 0;
  const plan = planWonCar(item, models, makeCar(100, 200, 0, 0), place);
  const ok = await setDownWhenFree(plan.record, {
    inUse: () => inside, blocked: () => false,
    load: async () => { loads += 1; inside = true; return 'view'; },
    show: () => assert.fail('shown while in use'),
  });
  assert.equal(ok, false);
  assert.equal(loads, 1);
  assert.equal(await setDownWhenFree(plan.record, { inUse: () => true, blocked: () => false, load: async () => assert.fail('loaded while in use'), show: () => {} }), false);
});
