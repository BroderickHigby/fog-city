// The rules of the robot that bumps cars (scenarios/bumped-cars.mjs), without the game.
import assert from 'node:assert/strict';
import test from 'node:test';
import { RULES, driving, gap, scenario, standing, waiting } from './scenarios/bumped-cars.mjs';
import { TASKS } from './tasks.mjs';

/** A car that drives north (north is -z): 4.8 m long, 1.9 m wide. */
const car = (id, x, z, more = {}) => ({ id, x, z, heading: 0, speed: 0, wait: 'signal', half: 2.4, wide: .95, model: 'sedan', ...more });

test('the space between a car and somebody on foot is measured from the body of the car', () => {
  const v = car(1, 0, 0);
  assert.equal(gap(v, { x: 0, z: -4.4 }).toFixed(2), '2.00', 'ahead of its nose');
  assert.equal(gap(v, { x: 1.95, z: 0 }).toFixed(2), '1.00', 'beside its door');
  assert.ok(gap(v, { x: .5, z: -2 }) < 0, 'in the middle of its hood');
  assert.equal(gap({ ...v, heading: Math.PI / 2 }, { x: 4.4, z: 0 }).toFixed(2), '2.00', 'a car that drives east');
});

test('it bumps the first car of a line that has room behind it, and one with somebody before it before all others', () => {
  const people = [{ id: 'p', x: 20, z: -6 }], line = [car(1, 0, 0), car(2, 0, 7), car(3, 10, 0), car(4, 20, 0), car(5, 30, 0, { wait: null }), car(6, 40, 0, { speed: 5 })];
  assert.deepEqual(waiting(line, people).map((v) => [v.id, v.before]), [[4, 1], [3, 0]], 'not the one with a car behind it, not the second of the line, not one that stands for no light and not one that rolls');
  assert.deepEqual(driving([car(1, 0, 0, { wait: null, speed: 8 }), car(2, 0, 16, { wait: null, speed: 8 }), car(3, 10, 0, { wait: null, speed: 2 }), car(4, 20, 0, { speed: 8 })]).map((v) => v.id), [2], 'the last car of a row that drives');
});

test('a car that stands for longer than two rounds of the light is a queue that does not go away', () => {
  const log = new Map(); let most;
  for (let t = 0; t <= RULES.stands + 1; t++) most = standing(log, [car('stands', 0, 0), car('creeps', 5, -t * .1), car('drives', 9, -t * 8)], t);
  assert.equal(most.car.id, 'stands'); assert.equal(most.seconds, RULES.stands + 1);
  assert.ok(most.seconds > RULES.stands);
  assert.equal(standing(log, [car('creeps', 5, -20)], RULES.stands + 40).seconds, 0, 'one that creeps on has not stood');
  assert.ok(!log.has('stands'), 'one that is gone is forgotten');
});

test('the robot names its task, and it can play on a site: it writes no address of its own', () => {
  assert.ok(TASKS[scenario.task]); assert.equal(scenario.id, 'bumped-cars');
});
