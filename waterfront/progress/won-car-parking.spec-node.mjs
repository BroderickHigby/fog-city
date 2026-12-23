// "Park it by your taxi" one placement at a time (won-car.mjs createWonCarParking): two placements that
// overlap never leave two won cars in the street.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createWonCarParking, wonCarId } from './won-car.mjs';

/** A street with slow set-downs: each set-down ends only when `finish()` runs. */
function street() {
  const cars = new Set(), waiting = [];
  return {
    cars,
    finish: () => { while (waiting.length) waiting.shift()(); },
    setDown: (record) => new Promise((done) => waiting.push(() => { cars.add(record.id); done(true); })),
    pickUp: (id) => cars.delete(id),
  };
}
const tick = () => new Promise((r) => setTimeout(r, 0));
const planner = (item) => async () => ({ record: { id: wonCarId(item) }, where: 'behind' });
const plan = async (item) => planner(item)();

test('a second placement during the first one\'s load: only the last car stays out', async () => {
  const s = street();
  const parking = createWonCarParking({ plan, setDown: s.setDown, pickUp: s.pickUp, inCar: () => false });
  const a = parking.park({ id: 'wes-pickup' });
  await tick();
  const b = parking.park({ id: 'dax-spider' }); // the garage closed and opened again during A's load
  for (let i = 0; i < 5; i++) { await tick(); s.finish(); }
  assert.equal(await a, 'behind');
  assert.equal(await b, 'behind');
  assert.deepEqual([...s.cars], ['parked:won:dax-spider'], 'two won cars are out');
  assert.equal(parking.out().id, 'parked:won:dax-spider');
  // and the next placement takes it back
  const c = parking.park({ id: 'wes-pickup' });
  for (let i = 0; i < 5; i++) { await tick(); s.finish(); }
  assert.equal(await c, 'behind');
  assert.deepEqual([...s.cars], ['parked:won:wes-pickup']);
});

test('no room for the new car: the car that was out comes back', async () => {
  const s = street();
  let room = true;
  const parking = createWonCarParking({ plan: async (item) => (room ? plan(item) : null), setDown: s.setDown, pickUp: s.pickUp, inCar: () => false });
  const a = parking.park({ id: 'wes-pickup' });
  for (let i = 0; i < 3; i++) { await tick(); s.finish(); }
  await a;
  room = false;
  const b = parking.park({ id: 'dax-spider' });
  for (let i = 0; i < 3; i++) { await tick(); s.finish(); }
  assert.equal(await b, false);
  assert.deepEqual([...s.cars], ['parked:won:wes-pickup']);
});

test('a placement that throws does not stop the next one', async () => {
  const s = street();
  let fail = true;
  const parking = createWonCarParking({
    plan: async (item) => { if (fail) { fail = false; throw new Error('no model'); } return plan(item); },
    setDown: s.setDown, pickUp: s.pickUp, inCar: () => false,
  });
  await assert.rejects(parking.park({ id: 'wes-pickup' }));
  const b = parking.park({ id: 'dax-spider' });
  for (let i = 0; i < 3; i++) { await tick(); s.finish(); }
  assert.equal(await b, 'behind');
});

test('the player is in the car: driving, and nothing is set down', async () => {
  const s = street();
  const parking = createWonCarParking({ plan, setDown: s.setDown, pickUp: s.pickUp, inCar: (id) => id === 'parked:won:wes-pickup' });
  assert.equal(await parking.park({ id: 'wes-pickup' }), 'driving');
  assert.equal(s.cars.size, 0);
});
