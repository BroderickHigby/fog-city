// The way into the Ferry Building, pass or fail:
// 1. From the sidewalk a walker goes straight under the sign, through the middle doors, into the market and to its back door,
//    at a jog and at a sprint. 2. The sign hangs in the open, over a walker's head. 3. Inside the market it is gone.
// In the browser: seen from the Embarcadero by day and at night (scripts/qa/waterfront/interiors/walk-in.mjs --house=ferry-building).
import assert from 'node:assert/strict';
import test from 'node:test';
import { makeFoot, stepFoot } from '../../src/sim/foot.ts';
import { circleBlockedBand, surfaceHeight } from '../../src/sim/world.ts';
import { loadRaceCity } from '../race/field-table.mjs';
import { ferryArcadeFootWorld } from '../south-waterfront/ferry-arcade-foot.mjs';
import { ferryTransform } from '../south-waterfront/plan.mjs';
import { ferrySign } from './ferry-sign.mjs';

const { world } = await loadRaceCity(), feet = ferryArcadeFootWorld(world), bay = ferryTransform().toWorld, sign = ferrySign(world);

for (const sprint of [false, true]) test('from the sidewalk under the sign through the market ' + (sprint ? 'at a sprint' : 'at a jog'), () => {
  const [x, z] = bay(0, -13);
  let p = makeFoot(x, surfaceHeight(feet, x, z, 20), z, 0), under = false, inside = false;
  assert.ok(!sign.within(p));
  for (const stop of [[0, 6], [0, 27], [30, 27], [0, 27], [0, 48], [0, 6], [0, -13]]) {
    const [tx, tz] = bay(...stop); let left = 1800;
    while (Math.hypot(tx - p.x, tz - p.z) > .4 && --left) {
      p = stepFoot(feet, { ...p, heading: Math.atan2(tx - p.x, p.z - tz) }, { steer: 0, throttle: 1, brake: sprint ? 1 : 0, actions: 0 }, [], []);
      if (Math.hypot(p.x - sign.at[0], p.z - sign.at[2]) < .5) under = true;
      if (sign.within(p)) inside = true;
    }
    assert.ok(left, 'stuck on the way to ' + stop);
  }
  assert.ok(under && inside && !sign.within(p));
});

test('the sign hangs in the open, over a walker', () => {
  const [x, y, z] = sign.at, ground = surfaceHeight(feet, x, z, y);
  assert.ok(y - ground > 3 && y - ground < 5, String(y - ground));
  assert.ok(!circleBlockedBand(feet, x, z, .7, y - .7, y + .7));
});
