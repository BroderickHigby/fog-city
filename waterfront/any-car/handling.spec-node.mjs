// Each kind of car drives its own way, all of them fun: quick, sharp, different.
import test from 'node:test';
import assert from 'node:assert/strict';
import { HANDLING, createLean, handlingOf } from './handling.mjs';
import { familyDrive } from './rules.mjs';
import { streetVehicles, electricVehicles } from '../street-vehicles.mjs';

test('every street family and sports car has its own numbers, and none is dull', () => {
  for (const { id } of [...streetVehicles, ...electricVehicles]) assert.ok(HANDLING[id], id);
  for (const [id, { quick }] of Object.entries(HANDLING)) {
    assert.ok(quick.grip >= 2.9 && quick.turnIn >= 1.8, id + ' turns hard');
    assert.ok(quick.pull >= 11 && quick.top >= 48, id + ' is quick (over 105 mph)');
    assert.equal(quick.kickdownTop, quick.top);
  }
  const q = (id) => handlingOf(id).quick;
  assert.ok(q('riptide-spider').top > q('sedan').top && q('sedan').top > q('cargo-van').top);
  assert.ok(q('bay-fastback').pull > q('compact-hatch').pull && q('compact-hatch').pull > q('service-van').pull);
  assert.ok(q('short-pickup').slide > q('compact-hatch').slide, 'the pickup throws its tail out');
  assert.equal(familyDrive({ id: 'cargo-van', mass: 2270 }).quick, q('cargo-van'));
});

/** Drive `id` at 25 m/s through a right bend of `rate` rad/s for `seconds`, then straight. */
function bend(id, rate, seconds, after = 0, dt = 1 / 60) {
  const lean = createLean(handlingOf(id).lean), car = { x: 0, z: 0, heading: 0, speed: 25 }, rolls = [];
  for (let t = 0; t < seconds + after; t += dt) {
    if (t < seconds) car.heading += rate * dt;
    car.x += Math.sin(car.heading) * 25 * dt;
    car.z -= Math.cos(car.heading) * 25 * dt;
    rolls.push(lean.step(car, dt).roll);
  }
  return rolls;
}
test('the body leans out of a bend, a van more than a hatch, and comes back level', () => {
  const van = bend('cargo-van', .8, 2, 3), hatch = bend('compact-hatch', .8, 2, 3);
  assert.ok(van[110] > .07 && van[110] < .13, 'the van leans to the left in a right bend: ' + van[110]);
  assert.ok(hatch[110] > .03 && van[110] > hatch[110] * 1.5);
  assert.ok(Math.abs(van.at(-1)) < .002 && Math.abs(hatch.at(-1)) < .002);
  assert.ok(Math.abs(bend('cargo-van', -.8, 2)[110] + van[110]) < 1e-9);
  for (let i = 1; i < van.length; i++) assert.ok(Math.abs(van[i] - van[i - 1]) < .01, 'no jump');
});
test('the lean is the same at 30 and at 120 frames a second', () => {
  assert.ok(Math.abs(bend('cargo-van', .8, 2, 0, 1 / 30).at(-1) - bend('cargo-van', .8, 2, 0, 1 / 120).at(-1)) < .004);
});
test('the nose dives under the brakes; a car in the air or set down elsewhere does not lean', () => {
  const lean = createLean(handlingOf('sedan').lean), car = { x: 0, z: 0, heading: 0, speed: 30 };
  let out;
  for (let i = 0; i < 30; i++) { car.speed -= .25; out = lean.step(car, 1 / 60); }
  assert.ok(out.pitch < -.015);
  const still = createLean(handlingOf('sedan').lean);
  still.step({ x: 0, z: 0, heading: 0, speed: 20 }, 1 / 60);
  assert.equal(still.step({ x: 500, z: 0, heading: 2, speed: 20 }, 1 / 60).roll, 0);
  assert.equal(still.step({ x: 500, z: 0, heading: 2.2, speed: 20 }, 1 / 60, true).roll, 0);
});
