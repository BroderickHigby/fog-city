import assert from 'node:assert/strict';
import test from 'node:test';
import { makeCar } from '../../src/sim/car.ts';
import { carLimits, stepCarBody, wholeCar } from './car-step.mjs';
import { createRig } from './feel.mjs';
import { PLAYER_TUNES, RACE_TUNES } from './tune.mjs';
import { profileWorld } from '../physics-eval/rig.mjs';
import { restingSuspension, wheelSupports } from '../suspension.mjs';

// One second coasting on dry, level pavement with a constant steering input.
function turn(speed, steer, tune = null) {
  const rig = createRig({ car: { ...makeCar(0, 0, 0), speed }, tune });
  for (let i = 0; i < 60; i++) rig.step({ steer });
  return { x: rig.car.x, lateral: rig.stats.maxTurn };
}

test('free driving at 90 km/h allows fine corrections and a hard turn is close to a race car\'s', () => {
  const right = turn(25, 1);
  assert.ok(right.lateral > 25 && right.lateral < 32, 'peak lateral acceleration in m/s²');
  assert.ok(right.x > 8 && right.x < 13, 'lateral travel in metres');
  assert.ok(Math.abs(right.x + turn(25, -1).x) < 1e-6);
  const small = turn(25, .2), medium = turn(25, .6);
  assert.ok(small.x > right.x * .2 && small.x < medium.x && medium.x < right.x);
});

test('city driving is quick, and close to the race tune', () => {
  const city = turn(15, 1), race = turn(25, 1, PLAYER_TUNES.taxi);
  // (1.13 g until the owner's play of 2026-12-24: the car has to turn after a race as it does in one)
  assert.ok(city.x > 5 && city.x < 9, city.x.toFixed(2));
  assert.ok(city.lateral > 17 && city.lateral < 25, city.lateral.toFixed(2));
  assert.ok(race.x > 8 && race.x < 13, race.x.toFixed(2));
});

test('a car that brakes to a stop across a slope stays there, driven by hand or by the game', () => {
  const road = { grip: 1, drag: 0, dragRight: 0, dragRear: 0, soft: 0, wheels: ['pavement', 'pavement', 'pavement', 'pavement'] };
  const flat = () => 0;
  // (`gas`: a touch of gas under the brake moves nothing)
  for (const manual of [true, false]) for (const grade of [.05, .15, .27, .4]) for (const gas of [0, .09]) {
    // (the street runs east, and the ground rises to the north)
    const world = profileWorld((z) => -z * grade, { from: -40, to: 40 });
    let car = { ...makeCar(-10, 0, Math.PI / 2), speed: 8 }, suspension = restingSuspension(wheelSupports(car, flat)), stood = null;
    for (let tick = 0; tick < 60 * 12; tick++) {
      const limits = carLimits(car, suspension, road.wheels, 0, { manual });
      ({ car, suspension } = stepCarBody({ world, car, input: { throttle: stood ? gas : 0, steer: 0, brake: 1, actions: 0 }, suspension, limits, roadFeel: road, tireHeight: flat, dt: 1 / 60, player: true }));
      if (!stood && Math.abs(car.speed) < .05) stood = { x: car.x, z: car.z };
    }
    const slid = Math.hypot(car.x - stood.x, car.z - stood.z);
    assert.ok(slid < .15 && car.lateral === 0, `${manual ? 'by hand' : 'Ride along'}, ${grade * 100}% across, gas ${gas}: ${slid.toFixed(2)} m down the slope, still at ${car.lateral.toFixed(2)} m/s`);
  }
});

test('a car that lost a number is told from a whole one', () => {
  const car = { ...makeCar(10, -20, 1), speed: 12 };
  assert.ok(wholeCar(car));
  assert.ok(wholeCar({ x: 1, z: 2, heading: 0, speed: 0 }), 'a car that names no height, slide or turn stands level and straight');
  for (const key of ['x', 'y', 'z', 'heading', 'speed', 'lateral', 'yawRate', 'vy']) for (const lost of [NaN, Infinity]) assert.equal(wholeCar({ ...car, [key]: lost }), false, `${key} ${lost}`);
});
