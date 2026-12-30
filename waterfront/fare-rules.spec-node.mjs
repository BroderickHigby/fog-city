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

test('a touch under 4 m/s costs $1; a harder collision costs more the harder it is, up to $8; a pedestrian $10; the fare never goes below zero', () => {
  const fare = metered(0, 1000);
  const after = (hits, impactSpeed, personBumps = 0) => ({ ...car, hits, impactSpeed, personBumps });
  const cost = (hit) => fare.quoteCents - priceFare(scoreRide(fare, car, hit));
  assert.equal(cost(after(1, 0)), 100);
  assert.equal(cost(after(1, 3.9)), 100, 'a touch while going round a slow car');
  assert.equal(cost(after(1, 4)), 340);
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
  // A metered pickup has no clock at all; a metered ride that runs late goes on, at 25 cents a second.
  assert.equal(updateFare({ ...waiting, left: 0.01 }, { ...car, z: -400 }, 100).phase, 'pickup');
  const overdue = updateFare(metered(0, 1000, { left: 0.5 }), { ...car, z: -400, speed: 10 }, 4.5);
  assert.deepEqual([overdue.phase, overdue.overdue, priceFare(overdue)], ['drop', 4, overdue.quoteCents - 100]);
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

test('a guided fare\'s deadline has time for the stop signs and signals between its two stops', async () => {
  const { controlSeconds, STOP_SIGN_S, SIGNAL_S } = await import('./taximeter.mjs');
  const rule = (s, kind) => ({ s, kind });
  const pickup = at(100), drop = at(700);
  assert.equal(controlSeconds([], pickup, drop), 0);
  assert.equal(controlSeconds(undefined, pickup, drop), 0);
  assert.equal(controlSeconds([rule(200, 'stop'), rule(400, 'stop')], pickup, drop), Math.ceil(2 * STOP_SIGN_S));
  assert.equal(controlSeconds([rule(200, 'signal'), rule(400, 'stop')], pickup, drop), Math.ceil(STOP_SIGN_S + SIGNAL_S));
  // Only what lies between the stops counts, whichever way the ride runs.
  assert.equal(controlSeconds([rule(50, 'stop'), rule(100, 'stop'), rule(400, 'stop'), rule(700, 'stop'), rule(900, 'signal')], pickup, drop), Math.ceil(STOP_SIGN_S));
  assert.equal(controlSeconds([rule(400, 'stop')], drop, pickup), Math.ceil(STOP_SIGN_S));
  assert.ok(STOP_SIGN_S > SIGNAL_S && SIGNAL_S > 0);
});

test('a guided fare booked before the far stop signs are known gets their time when they come', async () => {
  const { creditNewStops, controlSeconds } = await import('./taximeter.mjs');
  const rule = (s, kind) => ({ s, kind }), known = [rule(300, 'signal')], rules = [rule(200, 'stop'), rule(295, 'signal'), rule(400, 'stop'), rule(800, 'stop')];
  const booked = { quoteCents: 2500, allowance: 60, tripId: 'trip', phase: 'pickup', left: 90, pickup: at(100), drop: at(700) };
  const waiting = creditNewStops(booked, known, rules, 20);
  assert.equal(waiting.allowance, 60 + controlSeconds(rules, booked.pickup, booked.drop) - controlSeconds(known, booked.pickup, booked.drop), 'what a booking with all signs gives');
  assert.deepEqual([waiting.allowance, waiting.left], [69, 90]);
  // Aboard, only the signs that are still ahead count, and what the ride has gone over is paid back first.
  const aboard = { ...booked, phase: 'drop', left: 30 };
  assert.deepEqual([creditNewStops(aboard, known, rules, 250).left, creditNewStops(aboard, known, rules, 250).allowance], [34, 64]);
  assert.deepEqual([creditNewStops({ ...aboard, left: 0, overdue: 1.5 }, known, rules, 250)].map((f) => [f.left, f.overdue])[0], [2.5, 0]);
  // Nothing new, a fare that the player drives, a ride that is over, or none: all stays.
  for (const [fare, now] of [[aboard, known], [aboard, []], [{ ...aboard, manual: true }, rules], [{ ...aboard, tripId: undefined }, rules], [{ ...aboard, phase: 'complete' }, rules], [null, rules]]) assert.equal(creditNewStops(fare, known, now, 250), fare);
});

test('the guided driver, stopping at every sign, brings a fare in on its deadline once the signs are counted', async () => {
  // (2026-12-04, the first Ride Along fare from the Marina start: 587 m with four stop signs, nothing hit
  // and no time lost, took 64 s of running clock against 50 s and paid $12.91 of $19.86.)
  const { controlSeconds } = await import('./taximeter.mjs');
  const { spawnCab, advanceCab, tourInput, fareTarget, DT } = await import('./journey.mjs');
  const { drivingRule } = await import('./intersections.mjs');
  const { buildWorld } = await import('../src/sim/world.ts');
  const flat = buildWorld([]);
  const route = makeRoute({ edges: [{ id: 'e', name: 'Sign St', width: 11, lanes: 2, oneway: false, points: [[0, 0], [0, -900]] }], districts: [] });
  const booked = startFare(route, 30, () => true);
  // A stop sign every 110 m of the ride, as on the Marina's blocks.
  const rules = [];
  for (let s = booked.pickup.s + 80; s < booked.drop.s - 30; s += 110) rules.push({ ...route.at(s, route.lane(s)), kind: 'stop', node: 'n' + s, edge: 'e' });
  assert.equal(rules.length, 3);
  const extra = controlSeconds(rules, booked.pickup, booked.drop);
  function ride(allowance) {
    let car = spawnCab(flat, route, 30), fare = { ...booked, allowance, tripId: 'trip' };
    const state = {};
    let stopped = 0;
    for (let t = 0; t < 60 * 200 && fareTarget(fare); t++) {
      const pos = route.nearest(car.x, car.z), rule = drivingRule(rules, state, null, pos.s, car.speed, t + 1), passenger = fareTarget(fare);
      const stop = rule && rule.s < passenger.s ? rule : null, waiting = Boolean(stop) && Math.abs(stop.s - pos.s) < 4 && Math.abs(car.speed) < 1;
      if (waiting && fare.phase === 'drop') stopped++;
      car = advanceCab(flat, car, tourInput(route, car, pos, stop ?? passenger, 17, route.lane(pos.s)));
      fare = updateFare(fare, car, DT, waiting, true, false);
    }
    return { fare, stopped };
  }
  const before = ride(booked.allowance), after = ride(booked.allowance + extra);
  assert.equal(before.fare.phase, 'complete');
  assert.ok(before.stopped > 3 * 40, 'it stopped at the three signs: ' + before.stopped + ' ticks');
  assert.ok(priceFare(before.fare) < booked.quoteCents - 150, 'without the signs\' time it is late (6 s or more): ' + priceFare(before.fare) + ' of ' + booked.quoteCents);
  assert.equal(after.fare.phase, 'complete');
  assert.equal(priceFare(after.fare), booked.quoteCents, 'with it the fare is paid in full');
  assert.ok(after.fare.left < 8, 'and the deadline is still a deadline: ' + after.fare.left.toFixed(1) + ' s to spare');
});

test('the guided driver, stopping for a car standing in its lane, is given a stop sign\'s time for the stop, once', async () => {
  // (2026-12-04, the first Ride Along fare from the Marina start: 591 m against 68 s comes in with 4 s to spare
  // on an empty street, and one stop for a car turning out of Beach St at the jog on Scott St cost the cab
  // about 3 s of running clock: a ride that touched nothing paid less than its quote.)
  const { creditTrafficStop, STOP_SIGN_S, TRAFFIC_STOP_S } = await import('./taximeter.mjs');
  const { spawnCab, advanceCab, tourInput, fareTarget, DT } = await import('./journey.mjs');
  const { followingSpeed } = await import('./traffic.mjs');
  const { buildWorld } = await import('../src/sim/world.ts');
  assert.equal(TRAFFIC_STOP_S, STOP_SIGN_S);
  const flat = buildWorld([]);
  const route = makeRoute({ edges: [{ id: 'e', name: 'Queue St', width: 11, lanes: 2, oneway: false, points: [[0, 0], [0, -900]] }], districts: [] });
  const booked = startFare(route, 30, () => true);
  const model = { totalWidthM: 1.96, lengthM: 4.65 };
  // A car stands in the cab's lane `stops` metres past the pickup and drives off 3 s after the cab has stopped behind it.
  function ride(credit, stops) {
    let car = spawnCab(flat, route, 30), fare = { ...booked, tripId: 'trip' }, waits = 0;
    const cars = stops.map((s, i) => ({ id: 'c' + i, model, state: { ...route.at(booked.pickup.s + s, route.lane(booked.pickup.s + s)), speed: 0 }, held: 0 }));
    for (let t = 0; t < 60 * 200 && fareTarget(fare); t++) {
      const pos = route.nearest(car.x, car.z), cruise = followingSpeed(car, cars, 17, { route, pos, lane: route.lane(pos.s) });
      const waiting = fare.phase === 'drop' && cruise < 0.8 && Math.abs(car.speed) < 1 ? 'traffic' : null;
      if (waiting) waits++;
      for (const c of cars) {
        if (waiting && c.held >= 0 && Math.hypot(c.state.x - car.x, c.state.z - car.z) < 12) c.held += DT;
        if (c.held > 3) { c.held = -1; c.state.speed = 22; }
        c.state.z -= c.state.speed * DT;
      }
      car = advanceCab(flat, car, tourInput(route, car, pos, fareTarget(fare), cruise, route.lane(pos.s)));
      if (credit) fare = creditTrafficStop(fare, waiting, car.speed);
      fare = updateFare(fare, car, DT, Boolean(waiting), true, false);
    }
    return { fare, waits };
  }
  const empty = ride(true, []), plain = ride(false, [200]), given = ride(true, [200]), twice = ride(true, [150, 300]);
  assert.equal(priceFare(empty.fare), booked.quoteCents);
  assert.equal(empty.fare.trafficStops, undefined, 'no stop, no time');
  assert.ok(plain.waits > 120 && priceFare(plain.fare) < booked.quoteCents, 'without it the stop makes the ride late: ' + priceFare(plain.fare) + ' of ' + booked.quoteCents);
  assert.equal(given.fare.trafficStops, 1);
  assert.equal(priceFare(given.fare), booked.quoteCents, 'with it the fare is paid in full');
  assert.equal(twice.fare.trafficStops, 2);
  assert.equal(priceFare(twice.fare), booked.quoteCents);
  assert.ok(twice.fare.left < 8, 'and the deadline is still a deadline: ' + twice.fare.left.toFixed(1) + ' s to spare');
  // Standing on (the wait flickering as a car edges off) is one stop; a fare the player drives gets nothing.
  let fare = { ...booked, phase: 'drop', tripId: 'trip', left: 30 };
  for (const [waiting, speed] of [[null, 9], ['traffic', 0], [null, 0.5], ['traffic', 0], ['crosswalk', 0.2], [null, 2], ['traffic', 0]]) fare = creditTrafficStop(fare, waiting, speed);
  assert.deepEqual([fare.trafficStops, fare.left], [1, 30 + STOP_SIGN_S]);
  fare = creditTrafficStop(creditTrafficStop(fare, null, 9), 'crosswalk', 0);
  assert.deepEqual([fare.trafficStops, fare.left], [2, 30 + 2 * STOP_SIGN_S]);
  let driven = { ...booked, phase: 'drop', tripId: 'trip', left: 30, manual: true };
  driven = creditTrafficStop(creditTrafficStop(driven, null, 9), 'traffic', 0);
  assert.equal(driven.left, 30);
  // A deadline that ran out while the cab braked for the stop: the time first pays back what it went over.
  let over = { ...booked, phase: 'drop', tripId: 'trip', left: 0, overdue: 1.5 };
  over = creditTrafficStop(creditTrafficStop(over, null, 9), 'traffic', 0);
  assert.deepEqual([over.trafficStops, over.overdue, over.left], [1, 0, STOP_SIGN_S - 1.5]);
  assert.equal(priceFare(over), booked.quoteCents, 'the stop it was given time for costs it nothing');
  let long = { ...booked, phase: 'drop', tripId: 'trip', left: 0, overdue: 7 };
  long = creditTrafficStop(creditTrafficStop(long, null, 9), 'traffic', 0);
  assert.deepEqual([long.overdue, long.left], [7 - STOP_SIGN_S, 0], 'a ride already later than a stop\'s time stays late by the rest');
});
