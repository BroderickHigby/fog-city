// The turn line's place under the other race HUD lines, and the NOS bottle's reflection strength (nitro-cans-2 repair).
import test from 'node:test';
import assert from 'node:assert/strict';
import { turnLineTop, TURN_LINE } from './waypoints-view.js';
import { bottleEnvIntensity, BOTTLE_LIGHT } from './pickups-view.js';

test('the turn line keeps its place with nothing over it', () => {
  assert.equal(turnLineTop({}), TURN_LINE.top);
  assert.equal(turnLineTop({ width: 390 }), TURN_LINE.top);
});

test("the turn line goes under Dax's caption when one shows", () => {
  assert.equal(turnLineTop({ caption: 120, width: 1280 }), 128);
  assert.equal(turnLineTop({ caption: 40, width: 1280 }), TURN_LINE.top);
});

test('on a phone the turn line goes under the position line; on a desktop the position line is ignored', () => {
  assert.equal(turnLineTop({ status: 104, width: 390 }), 112);
  assert.equal(turnLineTop({ status: 104, width: 1280 }), TURN_LINE.top);
  assert.equal(turnLineTop({ status: 104, caption: 170, width: 390 }), 178);
});

test('the bottle reflects at full strength by day and dims at night, never under the floor', () => {
  assert.equal(bottleEnvIntensity(BOTTLE_LIGHT.day), BOTTLE_LIGHT.env);
  assert.equal(bottleEnvIntensity(1), BOTTLE_LIGHT.env);
  assert.equal(bottleEnvIntensity(.1), BOTTLE_LIGHT.floor);
  assert.ok(bottleEnvIntensity(.2) < BOTTLE_LIGHT.env && bottleEnvIntensity(.2) > BOTTLE_LIGHT.floor);
  assert.equal(bottleEnvIntensity(undefined), BOTTLE_LIGHT.env);
});
