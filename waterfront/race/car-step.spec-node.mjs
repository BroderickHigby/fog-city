import assert from 'node:assert/strict';
import test from 'node:test';
import { makeCar } from '../../src/sim/car.ts';
import { createRig } from './feel.mjs';
import { RACE_TUNES } from './tune.mjs';

// One second coasting on dry, level pavement with a constant steering input.
function turn(speed, steer, tune = null) {
  const rig = createRig({ car: { ...makeCar(0, 0, 0), speed }, tune });
  for (let i = 0; i < 60; i++) rig.step({ steer });
  return { x: rig.car.x, lateral: rig.stats.maxTurn };
}

test('free driving at 90 km/h allows fine corrections and limits a hard turn to road grip', () => {
  const right = turn(25, 1);
  assert.ok(right.lateral > 6 && right.lateral < 8, 'peak lateral acceleration in m/s²');
  assert.ok(right.x > 2 && right.x < 3, 'lateral travel in metres');
  assert.ok(Math.abs(right.x + turn(25, -1).x) < 1e-6);
  const small = turn(25, .2), medium = turn(25, .6);
  assert.ok(small.x > right.x * .2 && small.x < medium.x && medium.x < right.x);
});

test('city driving and the race tune retain their quicker response', () => {
  const city = turn(15, 1), race = turn(25, 1, RACE_TUNES.taxi);
  assert.ok(city.x > 3.6 && city.x < 3.9);
  assert.ok(race.x > 5.8 && race.x < 6.1);
});
