import test from 'node:test';
import assert from 'node:assert/strict';
import { FOOT, MILE, countdownText, distanceText, feet, feetText, miles, milesOf, withinText } from './units.mjs';

test('a distance reads in feet up close and in miles from about 500 ft on', () => {
  const m = (ft) => ft * FOOT;
  assert.deepEqual([0, 4, 17, 47, 94, 260, 430, 474].map((ft) => distanceText(m(ft))), ['0 ft', '5 ft', '15 ft', '50 ft', '90 ft', '250 ft', '450 ft', '450 ft']);
  assert.equal(distanceText(m(480)), '0.1 mi');
  assert.equal(distanceText(MILE * 0.34), '0.3 mi');
  assert.equal(distanceText(MILE * 9.94), '9.9 mi');
  assert.equal(distanceText(MILE * 12.4), '12 mi');
  assert.equal(distanceText(MILE * 1250), '1,250 mi');
  assert.equal(distanceText(NaN), '0 ft');
  assert.equal(distanceText(-3), '0 ft');
});

test('a countdown keeps feet to 1,000 ft; a reach rounds down; a length is exact', () => {
  assert.equal(countdownText(142), '470 ft');
  assert.equal(countdownText(MILE * 0.4), '0.4 mi');
  assert.equal(withinText(120), '390 ft', '393 ft: never promise more than the rule gives');
  assert.equal(withinText(MILE * 0.29), '0.2 mi');
  assert.equal(feetText(25), '82 ft');
  assert.equal(feet(1000), '3,281');
});

test('miles as numbers, and a part of a whole', () => {
  assert.equal(miles(430), '0.3');
  assert.equal(miles(48_400), '30.1');
  assert.equal(miles(1_950_600), '1,212');
  assert.equal(milesOf(18_600, 48_400), '11.6 of 30.1 mi');
});
