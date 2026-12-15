// The few rules the drive core mirrors because the web game keeps them inline (waterfront/main.js
// manualInput and tireHeight). When main.js changes one, this fails: update visionos/core/drive-core.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { MANUAL } from '../core/drive-core.mjs';

const main = readFileSync(new URL('../../waterfront/main.js', import.meta.url), 'utf8');
const manual = main.slice(main.indexOf('function manualInput(pad)'), main.indexOf('function step()', main.indexOf('function manualInput(pad)')));

test('the controller mapping is still main.js manualInput', () => {
  assert.ok(manual.length > 200, 'main.js manualInput found');
  const dz = MANUAL.stickDeadZone;
  assert.ok(manual.includes(`Math.abs(axis) > ${dz} ? (Math.sign(axis) * (Math.abs(axis) - ${dz})) / ${1 - dz} : 0`), 'stick dead zone');
  assert.ok(manual.includes('throttle: pedalTarget ? keyPedal : (pad?.buttons[7]?.value ?? 0) - (pad?.buttons[6]?.value ?? 0)'), 'triggers: RT gas, LT brake and reverse');
  assert.ok(manual.includes("brake: foot(' ') ? 1 : (pad?.buttons[5]?.value ?? 0)"), 'RB hand brake');
  assert.ok(manual.includes('kickdown: foot(\'shift\') || !!pad?.buttons[11]?.pressed'), 'kickdown on the right stick click');
  assert.ok(/handbrake: touchDriving \? touch\.has\('drift'\) : foot\(' '\) \|\| \(pad\?\.buttons\[5\]\?\.value \?\? 0\) > \.5/.test(main), 'hand brake threshold');
});

test('the digital pedals and steering are still main.js manualInput', () => {
  assert.ok(manual.includes('keySteer = keyboardSteering(keySteer, keyTurn, car.speed, DT);'));
  assert.ok(manual.includes(`keyPedal+=Math.sign(pedalTarget-keyPedal)*Math.min(Math.abs(pedalTarget-keyPedal),DT*${MANUAL.pedalRate});`), 'pedal ramp');
  assert.ok(manual.includes('if(keyPedal*pedalTarget<0 || pedalTarget===0)keyPedal=0;'), 'pedal reset');
  assert.ok(manual.includes(`const easedSteer=keySteer*(${String(MANUAL.easeBase).replace(/^0/, '')}+${String(MANUAL.easeGain).replace(/^0/, '')}*Math.abs(keySteer));`), 'eased steering');
});

test('the tyre contact on the street is still main.js tireHeight', () => {
  assert.ok(main.includes('return shore === null ? curbs.contact(x, z) || streetcars.contact(x, z) || surface.height(x, z)'), 'kerb, then the surface');
  assert.ok(main.includes('roadFeel = surface.sample(car, suspension, curbs.contact);'));
  assert.ok(main.includes("const limits = carLimits(car, suspension, roadFeel.wheels, wetness, { manual: mode === 'driver' && !handlingDoor,"));
  assert.ok(main.includes('suspension = collisionJolt(suspension, before, advanced, contacts, DT);'));
});
