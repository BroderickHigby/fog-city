// "Park it by your taxi" (won-car.mjs): the won car is a car the game draws, hits and offers a door for,
// and it is set down where there is room by the taxi.
import assert from 'node:assert/strict';
import test from 'node:test';
import { planWonCar, wonCarId, wonCarRecord, WON_CAR_SPOTS } from './won-car.mjs';
import { CARS } from './catalog.mjs';
import { sportsVehicles, streetVehicles, vehicleCircles } from '../street-vehicles.mjs';
import { bodyDistance, rideRecord } from '../sports-cars.mjs';
import { CAR, makeCar } from '../../src/sim/car.ts';

const models = [...sportsVehicles, ...streetVehicles];
const car = (id) => CARS.find((c) => c.id === id);
const place = (x, z, heading) => makeCar(x, z, heading, 0);
const taxi = makeCar(100, 200, 0, 0); // heading 0: north, -z ahead

test('a won car in the street is not a taken car, and it is a stray with a view of its own', () => {
  const { record } = planWonCar(car('wes-pickup'), models, taxi, place);
  assert.equal(record.id, 'parked:won:wes-pickup');
  assert.equal(record.id, wonCarId(car('wes-pickup')));
  // (a taken car has no picture, no body to hit and no door prompt: main.js and parked.mjs skip it)
  assert.ok(!record.taken, 'the car is taken: nothing in the street shows it');
  assert.equal(record.stray, true);
  assert.equal(record.viewKey, record.id, 'its view is its own: no other car of the model shares it');
  assert.equal(record.model.id, 'short-pickup');
  assert.equal(record.mass, record.model.mass);
  assert.equal(record.paint, car('wes-pickup').paint);
  assert.equal(record.home, record.state);
});

test('the won car is not the record of a car the player starts in (rideRecord): that one is taken', () => {
  const dax = car('dax-spider'), model = models.find((m) => m.id === dax.model);
  const { record } = planWonCar(dax, models, taxi, place);
  // The fault: a taken record, for a car nobody is in. The game skips a taken car (parked.mjs, main.js).
  assert.equal(rideRecord(model, record.state).taken, true);
  assert.ok(!('taken' in record), 'the won car has the field `taken`');
  // (a sports car too is a stray: main.js makes it a view of its own, of its model)
  assert.equal(record.stray, true);
  assert.equal(record.model.sports, true);
  assert.equal(record.viewKey, 'parked:won:dax-spider');
});

test('every car a rival can lose has a street model and a body, or stays in the garage (the black sedan)', () => {
  for (const item of CARS) {
    const plan = planWonCar(item, models, taxi, place);
    if (item.model === 'taxi-sedan') { assert.equal(plan, null, item.id); continue; }
    assert.ok(plan, item.id + ' has no model in the street');
    const circles = vehicleCircles(plan.record);
    assert.equal(circles.length, 3);
    for (const c of circles) assert.ok(Number.isFinite(c.x) && Number.isFinite(c.z) && c.r > 0.5, item.id);
    assert.ok(Number.isFinite(bodyDistance(plan.record, taxi.x, taxi.z)), item.id);
  }
});

test('the car is set down one car behind the taxi, on the taxi\'s heading', () => {
  const north = planWonCar(car('wes-pickup'), models, taxi, place);
  assert.equal(north.where, 'behind');
  assert.ok(Math.abs(north.record.state.x - 100) < 1e-9 && Math.abs(north.record.state.z - 208) < 1e-9, 'north: 8 m south of the taxi');
  assert.equal(north.record.state.heading, 0);
  const east = planWonCar(car('wes-pickup'), models, makeCar(100, 200, Math.PI / 2, 0), place);
  assert.ok(Math.abs(east.record.state.x - 92) < 1e-9 && Math.abs(east.record.state.z - 200) < 1e-9, 'east: 8 m west of the taxi');
  // (clear of the taxi's body: the nearest ends are more than 2 m apart)
  const gap = 8 - north.record.model.dimensions.halfLength - CAR.halfLength;
  assert.ok(gap > 2, 'gap ' + gap);
});

test('with no room behind the taxi the car goes ahead of it, then one car further, then nowhere', () => {
  const tried = [];
  const blockedAt = (...zs) => (model, state) => { tried.push(state.z); return zs.some((z) => Math.abs(state.z - z) < 1e-6); };
  const ahead = planWonCar(car('juno-hatch'), models, taxi, place, blockedAt(208));
  assert.equal(ahead.where, 'ahead');
  assert.ok(Math.abs(ahead.record.state.z - 192) < 1e-9);
  const further = planWonCar(car('juno-hatch'), models, taxi, place, blockedAt(208, 192));
  assert.equal(further.where, 'behind');
  assert.ok(Math.abs(further.record.state.z - 214) < 1e-9);
  tried.length = 0;
  assert.equal(planWonCar(car('juno-hatch'), models, taxi, place, () => { tried.push(1); return true; }), null);
  assert.equal(tried.length, WON_CAR_SPOTS.length, 'every spot is tried once');
  // (the model goes to the check: a wide car needs more room than a hatch)
  planWonCar(car('tobias-suv'), models, taxi, place, (model) => { assert.equal(model.id, 'utility-suv'); return false; });
});

test('the record is made for the state given (the ground height included)', () => {
  const model = models.find((m) => m.id === 'sedan');
  const state = makeCar(5, 6, 1, 12.5);
  const record = wonCarRecord(car('lark-sedan'), model, state);
  assert.equal(record.state, state);
  assert.equal(record.state.y, 12.5);
});
