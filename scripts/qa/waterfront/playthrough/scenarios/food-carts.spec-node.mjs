import assert from 'node:assert/strict';
import test from 'node:test';
import { STREET } from '../../../../../waterfront/wharf-west/jefferson-site.mjs';
import { CARTS, HITS, scenario, speedAtHit } from './food-carts.mjs';

test('the speed of a hit is the speed of the step before it', () => {
  const note = (step, speed, knocked) => [step, speed, 0, 0, 0, 0, 0, 0, 0, knocked];
  assert.equal(speedAtHit([note(1, 17.8, 2), note(2, 17.9, 2), note(3, 15.1, 3), note(4, 14, 3)]), 17.9);
  assert.equal(speedAtHit([note(1, 17.8, 2), note(2, 17.9, 2)]), null, 'a car that hit nothing loose has no such speed');
  assert.equal(speedAtHit([]), null);
});

test('every hit has a cart of its own, on the bay side of Jefferson Street, and the car comes from the street', () => {
  assert.equal(CARTS.length, HITS.length);
  assert.equal(new Set(CARTS.map((c) => c.key)).size, CARTS.length);
  for (const c of CARTS) {
    assert.ok(c.x > STREET.west && c.x < STREET.east);
    assert.ok(Math.cos(c.bearing) > .9, 'the bay is north');
  }
  assert.equal(scenario.task, 'keep food carts');
});
