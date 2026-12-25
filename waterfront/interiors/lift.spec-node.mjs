import assert from 'node:assert/strict';
import test from 'node:test';
import { deYoung } from '../de-young/house.mjs';
import { createLifts, RIDE } from './lift.mjs';

const base = 40, house = { ...deYoung, ground: base }, [low, high] = house.lift, DT = 1 / 60;
const at = (stop, off = 0) => { const [x, z] = house.toWorld(stop.at[0], stop.at[1] - off); return { x, z, y: base + stop.floor, grounded: true }; };
function ride(lifts, walker, seconds) {
  let foot = null, dark = 0;
  for (let t = 0; t < seconds; t += DT) { const r = lifts.step(DT, foot ? { ...walker, ...foot } : walker); if (r?.foot) { assert.equal(foot, null, 'one ride'); foot = r.foot; } dark = Math.max(dark, r?.dark ?? 0); }
  return { foot, dark };
}

test('the lift takes a walker to the other stop, once, and in the dark', () => {
  const lifts = createLifts([house], null), up = ride(lifts, at(low), 5);
  assert.ok(Math.abs(up.foot.y - base - high.floor) < .01 && up.dark > .9);
  // (looks out of the car)
  const [ox, oz] = house.toWorld(high.at[0] + high.out[0], high.at[1] + high.out[1]);
  assert.ok(Math.abs(up.foot.x + Math.sin(up.foot.heading) - ox) < .01 && Math.abs(up.foot.z - Math.cos(up.foot.heading) - oz) < .01);
  // Out of the car and in again: down.
  lifts.step(DT, at(high, 4));
  assert.ok(Math.abs(ride(lifts, at(high), 3).foot.y - base - low.floor) < .01);
});

test('nobody rides who only walks past the car, or stands a floor away', () => {
  const lifts = createLifts([house], null);
  assert.equal(ride(lifts, at(low, RIDE.half + .1), 3).foot, null);
  assert.equal(ride(lifts, { ...at(low), y: base + 6 }, 3).foot, null);
  for (let k = 0; k < 10; k++) { assert.equal(lifts.step(RIDE.wait / 2, at(low)), null); lifts.step(DT, at(low, 3)); }
});
