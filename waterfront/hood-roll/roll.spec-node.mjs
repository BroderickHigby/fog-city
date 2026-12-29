// Issue 684: a person never holds the player's car. Each test names the issue's pass or fail line.
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeCar, stepCar, CAR } from '../../src/sim/car.ts';
import { buildWorld } from '../../src/sim/world.ts';
import { DT } from '../../src/sim/contract.ts';
import { createHoodRolls } from './index.mjs';
import { startRoll, stepRoll, rollDraw, inCarBody, HOP_BELOW } from './roll.mjs';

const world = buildWorld([{ tileId: 'open', buildings: [], ground: null }]);
const R = 0.3;

/** Drive north at `speed` into a walker standing `ahead` metres in front, `side` off the centre line. */
function drive(speed, { ahead = 6, side = 0, ticks = 150, throttle = 0.4, watch = false } = {}) {
  const rolls = createHoodRolls();
  const w = { id: 7, x: side, z: -ahead, heading: Math.PI / 2, visible: true, roll: null };
  let car = { ...makeCar(0, 0, 0), speed };
  let minSpeed = Infinity, held = 0, started = null;
  for (let i = 0; i < ticks; i++) {
    const before = car;
    if (watch) rolls.watch(car, [w]);
    const obstacles = rolls.pass([{ x: w.x, z: w.z, r: R, person: true }], [w]);
    assert.equal(obstacles.length, 0, 'a person circle never reaches the car step');
    car = stepCar(world, car, { throttle, brake: 0, steer: 0 }, obstacles, 1, []);
    car = rolls.meet(before, car);
    if (w.roll && !started) started = { kind: w.roll.kind, tick: i, speed: before.speed, after: car.speed };
    rolls.step(DT, car);
    if (inCarBody(car, w.x, w.z, R, CAR.halfLength, CAR.halfWidth)) minSpeed = Math.min(minSpeed, Math.abs(car.speed));
    if (Math.abs(car.speed) < 0.05 && throttle > 0) held++;
  }
  return { started, minSpeed, held, car, w };
}

test('1. the car is never held: at 3, 8 and 15 m/s it keeps 85% of its speed through a person', () => {
  for (const v of [3, 8, 15]) {
    const r = drive(v);
    assert.ok(r.started, `a stunt starts at ${v} m/s`);
    assert.ok(r.started.after >= 0.85 * r.started.speed, `kept ${r.started.after.toFixed(2)} of ${r.started.speed.toFixed(2)}`);
    assert.equal(r.held, 0);
    assert.ok(r.car.z < r.w.z - CAR.halfLength, 'the car drove on past them');
  }
});

test('1b. from a standstill the car is not held either: creeping into a person, they hop aside', () => {
  const r = drive(0, { ahead: CAR.halfLength + 0.5, throttle: 0.25 });
  assert.equal(r.started?.kind, 'hop');
  assert.ok(r.car.z < -CAR.halfLength - 1, 'the car rolled on');
});

test('2. under 3 m/s: a hop aside with no flip, landing clear of the car body', () => {
  const roll = startRoll({ x: 0, z: 0, heading: 0, speed: 2 }, 0.2, -CAR.halfLength, CAR.halfWidth, 3);
  assert.equal(roll.kind, 'hop');
  let maxAngle = 0;
  while (roll.t < roll.air) { maxAngle = Math.max(maxAngle, Math.abs(rollDraw(roll, { x: 0.2, z: -2.3, heading: 0 }).angle)); stepRoll(roll, DT); }
  assert.equal(maxAngle, 0);
  const at = rollDraw(roll, { x: 0.2, z: -2.3, heading: 0 });
  assert.ok(!inCarBody({ x: 0, z: -2 * roll.air, heading: 0 }, at.x, at.z, R, CAR.halfLength, CAR.halfWidth), 'clear of the car');
});

test('3. from 3 m/s: over the hood, one full somersault about the car side axis, upright and beside the path on landing', () => {
  for (const v of [HOP_BELOW, 9, 20]) {
    const roll = startRoll({ x: 0, z: 0, heading: 0, speed: v }, -0.3, -CAR.halfLength, CAR.halfWidth, 4);
    assert.equal(roll.kind, 'hood');
    assert.deepEqual([roll.kx, roll.kz], [1, 0], 'turns about the car right (east for a car heading north)');
    let top = 0;
    while (roll.t < roll.air) { top = Math.max(top, rollDraw(roll, { x: -0.3, z: -2.3, heading: 0 }).lift); stepRoll(roll, DT); }
    assert.ok(top > 1.6, `up over the roof (${top.toFixed(2)} m)`);
    const land = rollDraw(roll, { x: -0.3, z: -2.3, heading: 0 });
    assert.ok(Math.abs(Math.cos(land.angle) - 1) < 1e-9, 'upright: a whole turn');
    assert.ok(land.lift <= 0.01, 'on the ground');
    assert.ok(Math.abs(land.x) >= CAR.halfWidth + 0.5, `beside the path (${land.x.toFixed(2)} m)`);
  }
});

test('4. they stand looking after the car, then walk back and end exactly where the walker is', () => {
  const roll = startRoll({ x: 0, z: 0, heading: 0, speed: 10 }, 0.4, -2.3, CAR.halfWidth, 5);
  const w = { x: 0.9, z: -2.6, heading: 2 };
  while (roll.t < roll.air + 0.5) stepRoll(roll, DT);
  assert.ok(Math.abs(rollDraw(roll, w).heading - 0) < 1e-9, 'facing after the car (north)');
  let last;
  while (stepRoll(roll, DT)) last = rollDraw(roll, w);
  assert.ok(Math.hypot(last.x - w.x, last.z - w.z) < 0.01, 'no jump when the stunt ends');
  assert.ok(Math.abs(last.heading - w.heading) < 0.02);
});

test('4b. nobody walks back onto their line while the car stands on it', () => {
  const rolls = createHoodRolls();
  const w = { id: 1, x: 0, z: -2, heading: 0, visible: true, roll: null };
  const car = { ...makeCar(0, 0, 0), speed: 4 };
  rolls.pass([{ x: 0, z: -2, r: R, person: true }], [w]);
  rolls.meet(car, car);
  const stopped = { ...car, speed: 0 };
  for (let i = 0; i < 60 * 8; i++) rolls.step(DT, stopped);
  assert.ok(w.roll, 'still waiting beside the car');
  for (let i = 0; i < 60 * 3; i++) rolls.step(DT, { ...stopped, z: 30 });
  assert.equal(w.roll, null, 'walks back once it has gone');
});

test('5. the run-out-of-the-way: someone with time to react dashes aside and is never hit', () => {
  const r = drive(9, { ahead: 12, watch: true, throttle: 0 });
  assert.equal(r.started?.kind, 'dive');
});

test('6. plain data: a stunt survives JSON and replays the same', () => {
  const a = startRoll({ x: 1, z: 2, heading: 0.7, speed: 12 }, 2, 1, CAR.halfWidth, 9);
  const b = JSON.parse(JSON.stringify(a));
  for (let i = 0; i < 50; i++) { stepRoll(a, DT); stepRoll(b, DT); }
  assert.deepEqual(rollDraw(a, { x: 0, z: 0, heading: 0 }), rollDraw(b, { x: 0, z: 0, heading: 0 }));
});
