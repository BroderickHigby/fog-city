// Run: node --test waterfront/pad-buttons.spec-node.mjs
// The controller's buttons as the owner asked for them on 2026-12-25 (GitHub issue 518).
import test from 'node:test';
import assert from 'node:assert/strict';
import { PAD, RACE_DOOR, padBoost, padDrift, padHorn, padY } from './pad-buttons.mjs';

const pad = (...held) => ({ axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: held.includes(i), value: Number(held.includes(i)) })) });

test('A is the boost, in a race and in free drive; the left bumper boosts only in a race', () => {
  assert.equal(padBoost(pad(PAD.a)), true);
  assert.equal(padBoost(pad(PAD.a), { race: true }), true);
  assert.equal(padBoost(pad(PAD.lb), { race: true }), true);
  assert.equal(padBoost(pad(PAD.lb)), false, 'in free drive the left bumper fires the gun');
  for (const i of [PAD.b, PAD.x, PAD.y, PAD.rb, PAD.r3]) assert.equal(padBoost(pad(i), { race: true }), false, 'button ' + i);
  assert.equal(padBoost(null), false);
});

test('B is the drift, like the right bumper', () => {
  assert.equal(padDrift(pad(PAD.b)), 1);
  assert.equal(padDrift(pad(PAD.rb)), 1);
  assert.equal(padDrift(pad(PAD.a, PAD.y, PAD.r3)), 0);
  assert.equal(padDrift(null), 0);
});

test('the press that closes a card does not boost, drift or honk; the bumpers still do', () => {
  assert.equal(padBoost(pad(PAD.a), { quiet: true, race: true }), false);
  assert.equal(padDrift(pad(PAD.b), { quiet: true }), 0);
  assert.equal(padHorn(pad(PAD.r3), { quiet: true }), false);
  assert.equal(padBoost(pad(PAD.lb), { quiet: true, race: true }), true);
  assert.equal(padDrift(pad(PAD.rb), { quiet: true }), 1);
});

test('the horn is a click of the right stick in the car; on foot that click runs', () => {
  assert.equal(padHorn(pad(PAD.r3)), true);
  assert.equal(padHorn(pad(PAD.r3), { onFoot: true }), false);
  assert.equal(padHorn(pad(PAD.a)), false);
});

test('Y is the door at any speed outside a race', () => {
  assert.equal(padY({}), 'door');
  assert.equal(padY({ speed: 40 }), 'door');
  assert.equal(padY({ onFoot: true }), 'door');
  assert.equal(padY({ onFoot: true, locked: true, rockets: true }), 'door', 'on foot in a race: back into a car');
});

test('in a race Y is the rocket, and the door only for a car at rest beside one that can be taken', () => {
  assert.equal(padY({ locked: true, rockets: true, speed: 40 }), 'rocket');
  assert.equal(padY({ locked: true, rockets: true, canLeave: true, speed: RACE_DOOR + 1 }), 'rocket');
  assert.equal(padY({ locked: true, rockets: true, canLeave: true, speed: 0 }), 'door');
  assert.equal(padY({ locked: true, speed: 0 }), 'locked', 'no rockets in this race: the notice says why nobody gets out');
});
