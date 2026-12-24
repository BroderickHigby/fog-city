import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loopHud, driveHud, LOOP_HUD_CSS } from './loop-hud.mjs';

test('the clean screen is on for the opening race, the run and the loop fare only', () => {
  assert.equal(loopHud({}), false);
  assert.equal(loopHud({ openingRun: true, racePhase: 'grid' }), true);
  assert.equal(loopHud({ openingRun: true, racePhase: 'idle' }), false);
  assert.equal(loopHud({ openingRun: false, racePhase: 'racing' }), false, 'other races keep their screen');
  assert.equal(loopHud({ runPhase: 'fare' }), true);
  assert.equal(loopHud({ parkRide: true }), true);
  assert.equal(loopHud({ runPhase: 'done', resultCard: true }), true, 'the calm screen stays behind the results card');
});

test('the clean screen keeps the controls and takes the extras away', () => {
  for (const gone of ['#album-photo-btn', '#pg-open', '#notice', '[data-key="horn"]', '#race-caption']) assert.ok(LOOP_HUD_CSS.includes(gone), gone);
  assert.ok(!/body\.loop-hud #touch\s*[,{]/.test(LOOP_HUD_CSS), 'touch controls stay while driving');
  assert.ok(/sticky-run-card #touch/.test(LOOP_HUD_CSS), 'no stick or pedals under the results card');
  assert.ok(/min-height: 44px/.test(LOOP_HUD_CSS), 'thumb-size buttons on the results card');
});

test('the note of a loop that ended early has nothing over it, and the Race button stays', () => {
  for (const id of ['#bayfm-line', '#notice', '#pg-open', '#hail']) assert.ok(LOOP_HUD_CSS.includes(`body.loop-again ${id}`), id);
  assert.ok(!/body\.loop-again #race-start[ ,{]/.test(LOOP_HUD_CSS));
});

test('nothing lies on the money note at the end of the race', () => {
  // (#race-caption stands at 74 px from the top and is 52 px high; the note begins at 94 px)
  assert.match(LOOP_HUD_CSS, /body:has\(#sticky-finish-note\) #race-caption \{ display: none !important; \}/);
  assert.match(LOOP_HUD_CSS, /loop-hud:has\(#sticky-coach:not\(\[hidden\]\)\) #race-caption \{ display: none !important; \}/);
});

test('an ordinary fare or shift gets the calm screen; free roam, walking and the loop do not take its class', () => {
  assert.equal(driveHud({ fare: 'drop' }), true);
  assert.equal(driveHud({ shiftOn: true }), true);
  assert.equal(driveHud({ fare: 'complete' }), false);
  assert.equal(driveHud({}), false);
  assert.equal(driveHud({ fare: 'drop', walking: true }), false);
  assert.equal(driveHud({ loop: true, fare: 'drop' }), false);
});
