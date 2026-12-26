import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CITY_PAY, CITY_STEPS, DISTRICT_STEPS, awayText, cityPay, cityPercentText, districtFullPay, districtPay, miles, milesOf, nextStep,
  percentText, stepsPassed,
} from './rules.mjs';

test('every milestone pays inside the streets band of the pay scale ($50 to $1,000)', () => {
  for (const step of CITY_STEPS) {
    assert.ok(cityPay(step) >= 5_000 && cityPay(step) <= 100_000, 'city ' + step);
    assert.equal(cityPay(step) % 100, 0, 'whole dollars');
  }
  for (const km of [0, 3, 10, 48.4, 95, 140, 400]) {
    for (const step of DISTRICT_STEPS) {
      const c = districtPay(km * 1000, step);
      assert.ok(c >= 5_000 && c <= 100_000, km + ' km at ' + step + '%: ' + c);
      assert.equal(c % 100, 0, 'whole dollars');
    }
  }
  assert.equal(cityPay(3), 0, 'no milestone, no pay');
  assert.equal(districtPay(10_000, 60), 0);
});

test('a bigger district pays more for all of it, and the way there pays less than the end', () => {
  assert.ok(districtFullPay(80_000) > districtFullPay(20_000));
  assert.equal(districtFullPay(1_000), 10_000, 'at least $100 for all of a small district');
  assert.equal(districtFullPay(500_000), 100_000, 'at most $1,000');
  for (const km of [12, 48, 90]) {
    const pays = DISTRICT_STEPS.map((s) => districtPay(km * 1000, s));
    for (let k = 1; k < pays.length; k++) assert.ok(pays[k] >= pays[k - 1], km + ' km: the pay rises with the step');
    assert.equal(pays.at(-1), districtFullPay(km * 1000));
  }
  // (the city's own ladder rises too)
  const ladder = CITY_STEPS.map((s) => CITY_PAY[s]);
  for (let k = 1; k < ladder.length; k++) assert.ok(ladder[k] > ladder[k - 1]);
});

test('steps passed are the ones above the last told, lowest first', () => {
  assert.deepEqual(stepsPassed(DISTRICT_STEPS, 0, 24.9), []);
  assert.deepEqual(stepsPassed(DISTRICT_STEPS, 0, 25), [25]);
  assert.deepEqual(stepsPassed(DISTRICT_STEPS, 0, 61), [25, 50], 'a long block can pass two at once');
  assert.deepEqual(stepsPassed(DISTRICT_STEPS, 50, 61), []);
  assert.deepEqual(stepsPassed(CITY_STEPS, 1, 100), [5, 10, 25, 50, 75, 100]);
  assert.equal(nextStep(CITY_STEPS, 0.4), 1);
  assert.equal(nextStep(CITY_STEPS, 1), 5);
  assert.equal(nextStep(DISTRICT_STEPS, 100), null);
});

test('a percent never reads 0% once something is driven, nor 100% before all of it is', () => {
  assert.equal(percentText(0), '0%');
  assert.equal(percentText(0.0001), '0.1%');
  assert.equal(percentText(99.97), '99.9%');
  assert.equal(percentText(100), '100%');
  assert.equal(percentText(42.06), '42.0%');
  // The city: one block of 100 m is 0.005% of 1,950 km; it must not read "0.00%".
  assert.equal(cityPercentText((100 / 1_950_000) * 100), '0.01%');
  assert.equal(cityPercentText(0.257), '0.25%');
  assert.equal(cityPercentText(9.999), '9.99%');
  assert.equal(cityPercentText(12.34), '12.3%');
  assert.equal(cityPercentText(0), '0%');
});

test('kilometres and distances read short', () => {
  assert.equal(miles(430), '0.3');
  assert.equal(miles(48_400), '30.1');
  assert.equal(miles(1_950_600), '1,212');
  assert.equal(milesOf(18_600, 48_400), '11.6 of 30.1 mi');
  assert.equal(awayText(47), '150 ft');
  assert.equal(awayText(347), '0.2 mi');
  assert.equal(awayText(2_430), '1.5 mi');
});
