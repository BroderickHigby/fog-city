import assert from 'node:assert/strict';
import test from 'node:test';
import { fareTarget, updateFare } from './journey.mjs';
import { chargeWaterCrash, createTaximeter, priceFare, quoteRide, scoreRide, signedDollars, WATER_CRASH_CENTS } from './taximeter.mjs';

const pickup = { s: 50, x: 0, z: 0, heading: 0 };
const drop = { s: 1050, x: 0, z: -1000, heading: 0 };
const route = { streets: [{ s: 0 }], at: () => ({ heading: 0 }) };
const terms = quoteRide(route, pickup, drop);
const fare = { ...terms, tripId: 'ride-one', phase: 'drop', left: terms.allowance, hold: 0, pickup, drop };
const car = { x: 0, z: -500, speed: 12, lateral: 0, hits: 0, personBumps: 0, impactSpeed: 0 };

test('a kilometre costs $25 at pickup in either direction and has a 73 second deadline', () => {
  assert.deepEqual(terms, { quoteCents: 2500, allowance: 73 });
  assert.deepEqual(quoteRide(route, drop, pickup), terms);
  assert.equal(priceFare(updateFare(fare, car, 60)), 2500);
  assert.equal(priceFare(updateFare(fare, { ...car, speed: 0 }, 60)), 2500);
});

test('only new impacts with a passenger aboard reduce the offer', () => {
  const hit = { ...car, hits: 1, impactSpeed: 6 };
  const charged = scoreRide(fare, car, hit);
  assert.equal(priceFare(charged), 2090);
  assert.equal(priceFare(scoreRide(charged, hit, hit)), 2090);
  assert.equal(priceFare(scoreRide(charged, hit, { ...hit, personBumps: 1 })), 1090);
  for (const phase of ['pickup', 'complete']) {
    assert.equal(priceFare(scoreRide({ ...fare, phase }, car, hit)), 2500);
  }
});

test('waiting at a signal pauses the deadline, lateness accrues by elapsed time and the payout bottoms out at zero', () => {
  const approach = updateFare({ ...fare, phase: 'pickup' }, car, 87);
  assert.equal(approach.left, fare.left);
  const atLight = updateFare({ ...fare, left: 1 }, car, 5, true);
  assert.equal(atLight.left, 1);
  const late = updateFare(atLight, car, 3);
  assert.equal(priceFare(late), 2450, 'two seconds late at 25 cents a second');
  const depleted = updateFare(late, car, 300);
  assert.equal(priceFare(depleted), 0);
  assert.equal(depleted.phase, 'complete');
  assert.equal(fareTarget(depleted), null);
  assert.equal(updateFare(depleted, car, 1), depleted);

});

test('a crash into the water with the rider aboard costs $5 and the ride goes on; with no rider aboard nothing', () => {
  const crashed = chargeWaterCrash(fare);
  assert.deepEqual([WATER_CRASH_CENTS, crashed.damageCents, crashed.lastFault, priceFare(crashed)], [500, 500, 'Water crash', 2000]);
  assert.equal(updateFare(crashed, car, 1 / 60).phase, 'drop', 'the ride goes on');
  assert.equal(chargeWaterCrash(chargeWaterCrash(fare)).damageCents, 1000, 'each crash costs the fee');
  for (const phase of ['pickup', 'complete']) assert.equal(chargeWaterCrash({ ...fare, phase }).damageCents ?? 0, 0, phase);
  assert.equal(chargeWaterCrash(null), null);
  // (a fare with less than the fee left ends there, as a collision that spends the last cent does)
  const spent = updateFare(chargeWaterCrash({ ...fare, damageCents: 2200 }), car, 1 / 60);
  assert.deepEqual([spent.damageCents, priceFare(spent), spent.phase, spent.depleted], [2500, 0, 'complete', true]);
});

test('the shift preserves earlier earnings and credits only the remaining fare once', async () => {
  let saved = JSON.stringify({ cents: 42226, rides: 49, recent: {} });
  const storage = { getItem: () => saved, setItem: (_, data) => { saved = data; } };
  const trip = { ...fare, phase: 'complete', damageCents: 500, overdue: 2 };
  const meter = createTaximeter(storage);
  await meter.settle(trip);
  await meter.settle(trip);
  const shift = createTaximeter(storage).read();
  assert.equal(shift.cents, 44176);
  assert.equal(shift.rides, 50);
});

test('a collision that spends the last cent ends the trip away from the destination', async () => {
  const damaged=scoreRide({...fare,damageCents:fare.quoteCents-1},car,{...car,hits:1});
  const ended=updateFare(damaged,car,1/60);
  assert.equal(ended.depleted,true);
  assert.equal(ended.phase,'complete');
  assert.ok(ended.left>0);
  const meter=createTaximeter(null);
  await meter.settle(ended);
  await meter.settle(ended);
  assert.equal(meter.read().cents,0);
  assert.equal(meter.read().rides,1);
});

test('race money and fares share one balance that can go below zero and reads "$1,000 down"', async () => {
  const saved = new Map([['fog-city-waterfront.shift.v1', JSON.stringify({ cents: 4250, rides: 2, recent: {} })]]);
  const storage = { getItem: (k) => saved.get(k) ?? null, setItem: (k, v) => saved.set(k, v) };
  const meter = createTaximeter(storage);
  // The v1 fares move over to the v2 wallet; the v1 key stays as it was.
  assert.equal(meter.read().cents, 4250);
  await meter.adjust('race:a:1:leg1', -100000);
  await meter.adjust('race:a:1:leg1', -100000);
  assert.equal(meter.read().cents, 4250 - 100000);
  assert.equal(meter.read().rides, 2);
  assert.equal(JSON.parse(saved.get('fog-city-waterfront.shift.v1')).cents, 4250);
  // A reload reads the negative balance back from the v2 key.
  assert.equal(createTaximeter(storage).read().cents, -95750);
  const trip = { ...fare, phase: 'complete', tripId: 'after-race' };
  await meter.settle(trip);
  assert.equal(meter.read().cents, -95750 + 2500);
  assert.equal(meter.read().rides, 3);
  await meter.adjust('race:a:2:leg1', 100000);
  assert.equal(meter.read().cents, 6750);
});

test('the signed balance groups thousands and says "down" below zero', () => {
  assert.equal(signedDollars(0), '$0.00');
  assert.equal(signedDollars(123450), '$1,234.50');
  assert.equal(signedDollars(100000), '$1,000.00');
  assert.equal(signedDollars(-100000), '$1,000 down');
  assert.equal(signedDollars(-95750), '$957.50 down');
  assert.equal(signedDollars(-123456789), '$1,234,567.89 down');
});

test('who watches the wallet hears of each new line once, a fare as a ride; a listener that breaks harms nobody', async () => {
  const meter = createTaximeter(null, () => 'x'), heard = [];
  meter.watch(() => { throw Error('a broken listener'); });
  meter.watch((line) => heard.push(line));
  await meter.adjust('happening:se-1', 700); await meter.adjust('happening:se-1', 700); await meter.adjust('race:2', -500); await meter.adjust(null, 100); await meter.adjust('half', 0.5);
  await meter.settle({ ...fare, tripId: 'ride-9', phase: 'complete' }); await meter.settle({ ...fare, tripId: 'ride-9', phase: 'complete' });
  assert.deepEqual(heard, [{ id: 'happening:se-1', cents: 700, ride: false }, { id: 'race:2', cents: -500, ride: false }, { id: 'ride-9', cents: 2500, ride: true }]);
  assert.equal(meter.read().cents, 2700);
});
