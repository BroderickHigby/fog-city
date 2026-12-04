// The rules of a fare that the taximeter spec does not reach: the price formula the leaderboard's
// daily ceiling is built from, the lengths the game books, the collision charges, where and how a
// cab has to stop, and a wallet that cannot be read or written.
// node --test waterfront/fare-rules.spec-node.mjs
import assert from 'node:assert/strict';
import test from 'node:test';
import { makeRoute } from './route.mjs';
import { startFare, updateFare } from './journey.mjs';
import { createTaximeter, priceFare, quoteRide, scoreRide } from './taximeter.mjs';
import { BEST_FARE_CENTS, FARE_BASE_CENTS, FARE_CENTS_PER_METRE, LONGEST_RIDE_M, SHORTEST_RIDE_M } from '../server/leaderboard/daily.mjs';

const straight = { streets: [{ s: 0 }], at: () => ({ heading: 0 }) };
const at = (s) => ({ s, x: 0, z: -s, heading: 0 });
const car = { x: 0, z: 0, speed: 0, lateral: 0, hits: 0, personBumps: 0, impactSpeed: 0 };
const metered = (pickupS, dropS, extra = {}) => {
  const pickup = at(pickupS), drop = at(dropS), terms = quoteRide(straight, pickup, drop);
  return { ...terms, tripId: 'trip', phase: 'drop', left: terms.allowance, hold: 0, pickup, drop, ...extra };
};

test('the price is the base fare plus the metres, the same numbers the leaderboard ceiling is built from', () => {
  for (const metres of [0, 1, 240, 779.4, 1600, LONGEST_RIDE_M])
    assert.equal(quoteRide(straight, at(100), at(100 + metres)).quoteCents, FARE_BASE_CENTS + Math.round(metres * FARE_CENTS_PER_METRE), metres + ' m');
  assert.equal(quoteRide(straight, at(0), at(LONGEST_RIDE_M)).quoteCents, BEST_FARE_CENTS, 'the best fare the board accepts');
  assert.ok(quoteRide(straight, at(0), at(LONGEST_RIDE_M + 1)).quoteCents > BEST_FARE_CENTS);
});

test('a turn on the way buys time, not money', () => {
  const corner = (...turnsAt) => ({ streets: [{ s: 0 }, ...turnsAt.map((s) => ({ s }))],
    at: (s) => ({ heading: turnsAt.filter((t) => s > t).length * Math.PI / 2 }) });
  const none = quoteRide(corner(), at(50), at(950));
  const one = quoteRide(corner(500), at(50), at(950));
  const two = quoteRide(corner(300, 600), at(50), at(950));
  assert.deepEqual([one.quoteCents, two.quoteCents], [none.quoteCents, none.quoteCents]);
  assert.ok(one.allowance > none.allowance && two.allowance > one.allowance, [none.allowance, one.allowance, two.allowance].join(' '));
  // A corner outside the ride, or a street record that carries straight on, changes nothing.
  assert.deepEqual(quoteRide(corner(990), at(50), at(950)), none);
  assert.deepEqual(quoteRide({ streets: [{ s: 0 }, { s: 500 }], at: () => ({ heading: 0 }) }, at(50), at(950)), none);
});

test('rides booked along an open street run 240 to 780 m and never quote over the board\'s best fare', () => {
  const route = makeRoute({ edges: [{ oneway: true, lanes: 3, width: 12, points: [[0, 0], [0, -4000]] }], districts: [] });
  const lengths = new Set();
  for (let sequence = 0; sequence <= 80; sequence++) for (const hail of [null, { id: 7, stop: { ...route.at(300, 4), side: 1 } }]) {
    const fare = startFare(route, 100, () => true, hail, false, sequence);
    const metres = fare.drop.s - fare.pickup.s;
    assert.ok(metres >= SHORTEST_RIDE_M - 1e-6 && metres < 780, 'sequence ' + sequence + ': ' + metres + ' m');
    assert.ok(metres <= LONGEST_RIDE_M && fare.quoteCents <= BEST_FARE_CENTS);
    assert.equal(fare.quoteCents, quoteRide(route, fare.pickup, fare.drop).quoteCents);
    assert.equal(fare.phase, 'pickup');
    lengths.add(Math.round(metres));
  }
  assert.ok(lengths.size > 40, 'the rides differ in length: ' + lengths.size);
  // No fare is offered where no curb is open, or (guided) with the end of the street too near.
  assert.equal(startFare(route, 100, () => false), null);
  assert.equal(startFare(route, route.length - 150), null);
});

test('a collision costs more the harder it is, up to $8; a pedestrian $10; the fare never goes below zero', () => {
  const fare = metered(0, 1000);
  const after = (hits, impactSpeed, personBumps = 0) => ({ ...car, hits, impactSpeed, personBumps });
  const cost = (hit) => fare.quoteCents - priceFare(scoreRide(fare, car, hit));
  assert.equal(cost(after(1, 0)), 200);
  assert.ok(cost(after(1, 4)) < cost(after(1, 12)));
  assert.equal(cost(after(1, 40)), 800);
  assert.equal(cost(after(1, 400)), 800);
  assert.equal(cost(after(2, 40)), 1600, 'two impacts in one tick are two charges');
  assert.equal(cost(after(0, 0, 1)), 1000);
  assert.equal(scoreRide(fare, car, after(1, 9)).lastFault, 'Collision');
  assert.equal(scoreRide(fare, car, after(1, 9, 1)).lastFault, 'Pedestrian contact');
  const wrecked = scoreRide(fare, car, after(0, 0, 9));
  assert.equal(wrecked.damageCents, fare.quoteCents);
  assert.equal(priceFare(wrecked), 0);
  assert.equal(priceFare({ ...wrecked, overdue: 30 }), 0, 'lateness on top of damage still pays nothing, never a debt');
  assert.equal(scoreRide(fare, after(3, 9, 2), after(3, 9, 2)), fare, 'no new contact: the same fare object');
});

test('a guided cab must stand within 3.25 m of the stop for a full second; rolling past or stopping short does nothing', () => {
  const fare = metered(0, 1000, { phase: 'drop' });
  const run = (state, seconds, f = fare) => { for (let i = 0; i < Math.round(seconds * 60); i++) f = updateFare(f, { ...car, ...state }, 1 / 60); return f; };
  assert.equal(run({ z: -1000 }, 0.9).phase, 'drop', 'not yet a second');
  assert.equal(run({ z: -1000 }, 1.1).phase, 'complete');
  assert.equal(run({ z: -997 }, 1.1).phase, 'complete', '3 m short is at the stop');
  assert.equal(run({ z: -996 }, 3).phase, 'drop', '4 m short is not');
  assert.equal(run({ z: -1000, speed: 1 }, 3).phase, 'drop', 'creeping at 1 m/s never counts');
  // Moving off before the second is up starts the count again.
  const left = run({ z: -1000, speed: 3 }, 0.1, run({ z: -1000 }, 0.8));
  assert.equal(left.hold, 0);
  assert.equal(run({ z: -1000 }, 0.5, left).phase, 'drop');
});

test('a hand-driven cab may stop anywhere in the 16 m by 7.6 m box along the curb', () => {
  const fare = metered(0, 1000, { manual: true });
  const stopAt = (x, z) => { let f = fare; for (let i = 0; i < 66; i++) f = updateFare(f, { ...car, x, z }, 1 / 60); return f.phase; };
  assert.equal(stopAt(0, -993), 'complete', '7 m before the rider');
  assert.equal(stopAt(0, -1007), 'complete', '7 m past');
  assert.equal(stopAt(3.5, -1000), 'complete', 'a lane out');
  assert.equal(stopAt(0, -991), 'drop');
  assert.equal(stopAt(4, -1000), 'drop', 'two lanes out is not at the curb');
});

test('the rider boards into the metered deadline, and only an unmetered challenge fare can expire', () => {
  const waiting = metered(0, 1000, { phase: 'pickup', left: 90 });
  const boarded = updateFare(waiting, { ...car, z: -400 }, 1 / 60, false, true, true);
  assert.deepEqual([boarded.phase, boarded.left], ['drop', waiting.allowance], 'aboard, wherever the cab is');
  const { tripId, ...challenge } = waiting;
  assert.deepEqual([updateFare(challenge, car, 1 / 60, false, true, true).left], [105]);
  const late = updateFare({ ...challenge, left: 0.01 }, { ...car, z: -400 }, 1);
  assert.equal(late.phase, 'expired');
  assert.equal(updateFare(late, car, 1), late, 'an expired fare is over');
  // A metered pickup has no clock at all; a metered ride that runs late goes on, at 50 cents a second.
  assert.equal(updateFare({ ...waiting, left: 0.01 }, { ...car, z: -400 }, 100).phase, 'pickup');
  const overdue = updateFare(metered(0, 1000, { left: 0.5 }), { ...car, z: -400, speed: 10 }, 4.5);
  assert.deepEqual([overdue.phase, overdue.overdue, priceFare(overdue)], ['drop', 4, overdue.quoteCents - 200]);
  assert.equal(overdue.metres, 45, 'the distance driven with the rider aboard');
});

test('a wallet that cannot be read starts at zero and one that cannot be written still counts the shift', async () => {
  const trip = metered(0, 1000, { phase: 'complete' });
  const holding = (text) => ({ getItem: () => text, setItem() {} });
  for (const text of ['{not json', '{"cents":"9999","rides":1}', '{"cents":1.5,"rides":1}', '{"cents":100,"rides":-1}', 'null', '[]'])
    assert.equal(createTaximeter(holding(text)).read().cents, 0, text);
  // (the v1 key never held a debt: a negative value there is not believed)
  const v1 = { getItem: (k) => (k.endsWith('shift.v1') ? '{"cents":-5000,"rides":1}' : null), setItem() {} };
  assert.equal(createTaximeter(v1).read().cents, 0);
  const full = { getItem: () => null, setItem() { throw new Error('quota'); } };
  const meter = createTaximeter(full);
  await meter.settle(trip);
  await meter.settle(trip);
  assert.deepEqual([meter.read().cents, meter.read().rides, meter.read().available], [2500, 1, false]);
  // Nothing is paid for a ride that is not over, has no trip id, or for race money that is not whole cents.
  const fresh = createTaximeter(null);
  await fresh.settle({ ...trip, phase: 'drop' });
  await fresh.settle({ ...trip, tripId: undefined });
  await fresh.adjust('race:x', 12.5);
  await fresh.adjust('', 100);
  assert.deepEqual([fresh.read().cents, fresh.read().rides, fresh.read().available], [0, 0, false]);
});
