import test from 'node:test';
import assert from 'node:assert/strict';
import { makeCar } from '../src/sim/car.ts';
import { buildWorld } from '../src/sim/world.ts';
import { advanceCab, DT } from './journey.mjs';
import { restingSuspension } from './suspension.mjs';
import { carLimits } from './race/car-step.mjs';
import { tireContactLimits } from './landscape/driving-surface.mjs';

const world = buildWorld([]),
  dry = Array(4).fill('pavement');
const input = { throttle: 0, steer: 0, brake: 0, actions: 0 };
function run(steering, surfaces, loads, seconds = 0.3, speed = 15) {
  let car = { ...makeCar(0, 0, 0, 0), speed };
  const contact = tireContactLimits(car, { ...restingSuspension(), normalLoad: loads }, surfaces, 0);
  for (let i = 0; i < Math.round(seconds / DT); i++) {
    car = advanceCab(world, car, { ...input, ...steering }, [], [], 1, undefined, contact);
  }
  return car;
}
test('front wheel direction has no steering authority when both front tires lift', () => {
  const steered = { steer: 0.8 };
  assert(run(steered, dry, [0, 0, 1, 1]).steer > 0.06);
  assert.equal(run(steered, dry, [0, 0, 1, 1]).yawRate, 0);
  assert(run(steered, dry, [1, 1, 1, 1]).yawRate > 0.1);
  const falling = run({ throttle: 1, steer: 0.8 }, dry, [0, 0, 0, 0]);
  assert(falling.speed < 15 && falling.speed > 14.8 && falling.yawRate === 0);
});
test('braking yaws toward the side with more purchase, mirrored for the opposite shoulder and reverse', () => {
  const right = ['meadow', 'pavement', 'meadow', 'pavement'];
  const left = right.slice().reverse(),
    loads = [1, 1, 1, 1];
  const braking = { brake: 1 };
  const a = run(braking, right, loads),
    b = run(braking, left, loads);
  assert(a.yawRate > 0.03 && a.speed < 14);
  assert(Math.abs(a.yawRate + b.yawRate) < 1e-6);
  assert(run(braking, right, loads, 0.3, -6).yawRate < -0.02);
  assert.equal(run(braking, dry, loads).yawRate, 0);
  assert(run({ brake: 0.08 }, right, loads).yawRate === 0);
});

test('load transfer costs grip even when all four tyres remain in contact', () => {
  const car = makeCar(0, 0, 0, 0);
  const limits = (normalLoad, wet = 0) => carLimits(car, { normalLoad }, dry, wet, { manual: true }).capacity;
  const balanced = limits([1, 1, 1, 1]);
  const cornering = limits([1.8, .2, 1.8, .2]);
  const sum = a => a.reduce((total, value) => total + value, 0);
  assert(cornering[0] > balanced[0] && cornering[0] < 1.8 * balanced[0]);
  assert(cornering[1] > 0 && cornering[1] < balanced[1]);
  assert(sum(cornering) < sum(balanced));
  assert.deepEqual(limits([.2, 1.8, .2, 1.8]), cornering.slice().reverse());
  assert(sum(limits([1.8, .2, 1.8, .2], 1)) < sum(cornering));
  assert.equal(sum(limits([0, 0, 0, 0])), 0);
});
