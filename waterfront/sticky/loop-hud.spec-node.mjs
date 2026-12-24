import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loopHud, LOOP_HUD_CSS } from './loop-hud.mjs';

test('the clean screen is on for the opening race, the run and the loop fare only', () => {
  assert.equal(loopHud({}), false);
  assert.equal(loopHud({ openingRun: true, racePhase: 'grid' }), true);
  assert.equal(loopHud({ openingRun: true, racePhase: 'idle' }), false);
  assert.equal(loopHud({ openingRun: false, racePhase: 'racing' }), false, 'other races keep their screen');
  assert.equal(loopHud({ runPhase: 'fare' }), true);
  assert.equal(loopHud({ parkRide: true }), true);
});

test('the clean screen keeps the controls and takes the extras away', () => {
  for (const gone of ['#album-photo-btn', '#pg-open', '#notice', '[data-key="horn"]', '#race-caption']) assert.ok(LOOP_HUD_CSS.includes(gone), gone);
  assert.ok(!/body\.loop-hud #touch\s*[,{]/.test(LOOP_HUD_CSS), 'touch controls stay while driving');
  assert.ok(/sticky-run-card #touch/.test(LOOP_HUD_CSS), 'no stick or pedals under the results card');
  assert.ok(/min-height: 44px/.test(LOOP_HUD_CSS), 'thumb-size buttons on the results card');
});
