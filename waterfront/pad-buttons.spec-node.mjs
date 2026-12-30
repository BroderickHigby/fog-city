// Run: node --test waterfront/pad-buttons.spec-node.mjs
// The controller's buttons as the owner asked for them on 2026-12-25 (GitHub issue 518).
import test from 'node:test';
import assert from 'node:assert/strict';
import { PAD, RACE_DOOR, cardPad, cardTakes, drivesOn, padBoost, padDrift, padHorn, padPedals, padUp, padY } from './pad-buttons.mjs';

const pad = (...held) => ({ axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: held.includes(i), value: Number(held.includes(i)) })) });

test('A is the boost, in a race and in free drive; the left bumper boosts only in a race', () => {
  assert.equal(padBoost(pad(PAD.a)), true);
  assert.equal(padBoost(pad(PAD.a), { race: true }), true);
  assert.equal(padBoost(pad(PAD.lb), { race: true }), true);
  assert.equal(padBoost(pad(PAD.lb)), false, 'in free drive the left bumper fires the gun');
  for (const i of [PAD.b, PAD.x, PAD.y, PAD.rb, PAD.r3]) assert.equal(padBoost(pad(i), { race: true }), false, 'button ' + i);
  assert.equal(padBoost(null), false);
});

test('the gas that is still down when the player gets out is no trigger: on foot it counts once it was let go', async () => {
  const { footTrigger } = await import('./pad-buttons.mjs'), gun = footTrigger();
  assert.deepEqual([[1, false], [1, true], [.7, true], [.4, true], [1, true]].map(([value, onFoot]) => gun(value, onFoot)), [0, 0, 0, 0, 0], 'from the car with the pedal down');
  assert.deepEqual([[0, true], [.5, true], [1, true]].map(([value, onFoot]) => gun(value, onFoot)), [0, .5, 1], 'let go once, then it raises and fires');
  assert.deepEqual([[.03, false], [.5, true]].map(([value, onFoot]) => gun(value, onFoot)), [0, .5], 'out of the car with the foot off the gas: the first pull counts');
  assert.equal(footTrigger()(1, true), 1, 'the player was on foot from the start');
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

test('with a card over the road A starts and B closes, and that press does nothing else', () => {
  assert.deepEqual(cardPad({ a: true }), { start: true, close: false, taken: true });
  assert.deepEqual(cardPad({ b: true }), { start: false, close: true, taken: true });
  assert.deepEqual(cardPad({ a: true, b: true }), { start: false, close: true, taken: true });
  assert.deepEqual(cardPad({}), { start: false, close: false, taken: false });
});

test('a player who drives on keeps A for the boost and B for the drift: a boost never starts a race or an activity', () => {
  assert.equal(drivesOn(20, 0), true, '45 mph, off the gas');
  assert.equal(drivesOn(0, 1), true, 'standing, on the gas');
  assert.equal(drivesOn(4, 0), false, 'rolling out at 9 mph');
  assert.deepEqual(cardPad({ a: true, driving: true }), { start: false, close: false, taken: false });
  assert.deepEqual(cardPad({ b: true, driving: true }), { start: false, close: true, taken: false }, 'the card goes and the car drifts');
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

test('up on the D-pad puts the car back; with the ray gun out it changes the shot, until the screen asks for the reset', () => {
  assert.equal(padUp(), 'reset');
  assert.equal(padUp({ kinds: true }), 'shot');
  assert.equal(padUp({ kinds: true, asked: true }), 'reset');
  assert.equal(padUp({ asked: true }), 'reset');
});

test('under the shift\'s total only A, B and the D-pad are the card\'s: the car drives off, X calls a rider and Y gets out', () => {
  const takes = (kind, ...held) => cardTakes(kind, (i) => held.includes(i));
  for (const i of [PAD.a, PAD.b, PAD.up, PAD.down, PAD.left, PAD.right]) assert.equal(takes('sticky-shift-card', i), true, 'button ' + i);
  for (const i of [PAD.x, PAD.y, PAD.lb, PAD.rb, PAD.lt, PAD.rt, PAD.r3]) assert.equal(takes('sticky-shift-card', i), false, 'button ' + i);
  assert.equal(takes('sticky-shift-card'), false, 'the pedals and the stick stay the car\'s');
  assert.equal(takes('sticky-run-card'), true, 'nothing is driven under a run\'s results');
  assert.equal(takes(undefined, PAD.rt), true, 'nor under the sheet of the day');
});

test('the list after a race has the buttons that it names, D-pad, A and B: a rider, the door and the horn are the road\'s (issue 891)', () => {
  const takes = (...held) => cardTakes('race-end-choice', (i) => held.includes(i));
  for (const i of [PAD.a, PAD.b, PAD.up, PAD.down, PAD.left, PAD.right]) assert.equal(takes(i), true, 'button ' + i);
  for (const name of ['x', 'y', 'lb', 'rb', 'lt', 'rt', 'l3', 'r3']) assert.equal(takes(PAD[name]), false, name);
  assert.equal(takes(), false, 'nothing is pressed');
  assert.equal(takes(PAD.rt, PAD.a), true, 'A with the gas down');
});

test('on the street the brake wins over a gas that is still down, as in a race', () => {
  const pedals = (rt, lt) => padPedals({ axes: [0, 0], buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: false, value: i === PAD.rt ? rt : i === PAD.lt ? lt : 0 })) });
  assert.deepEqual([pedals(1, 0), pedals(.4, .03), pedals(0, 0)], [1, .4, 0], 'the gas alone, with a trigger that never rests at zero');
  assert.deepEqual([pedals(0, 1), pedals(1, 1), pedals(1, .6)], [-1, -1, -.6], 'one foot each: he slows down');
  assert.equal(padPedals(null), 0);
});

test('padUp: a riding trainer has D-pad up as a harder gear, unless the reset prompt asks for it', () => {
  assert.equal(padUp({ gears: true }), 'gear');
  assert.equal(padUp({ gears: true, asked: true }), 'reset');
  assert.equal(padUp({ gears: true, kinds: true }), 'shot');
  assert.equal(padUp({ kinds: true, asked: true }), 'reset');
  assert.equal(padUp(), 'reset');
});

test('B brakes as well as drifts off the gas at speed, never on the gas, at a crawl, going backwards or under a card (issue 709)', async () => {
  const { padDriftBrake, B_BRAKE } = await import('./pad-buttons.mjs');
  const pad = (b, rt = 0) => ({ buttons: Array.from({ length: 16 }, (_, i) => ({ pressed: i === 1 ? b : i === 7 && rt > 0, value: i === 1 ? Number(b) : i === 7 ? rt : 0 })) });
  assert.equal(padDriftBrake(pad(true), { speed: 20 }), B_BRAKE.amount, 'off the gas at 45 mph');
  assert.equal(padDriftBrake(pad(true, .8), { gas: .8, speed: 20 }), 0, 'on the gas it only drifts');
  assert.equal(padDriftBrake(pad(true), { speed: 1 }), 0, 'never a reverse at a crawl');
  assert.equal(padDriftBrake(pad(true), { speed: -8 }), 0, 'never a push while backing up');
  assert.equal(padDriftBrake(pad(true), { speed: 20, quiet: true }), 0, 'a card has B');
  assert.equal(padDriftBrake(pad(false), { speed: 20 }), 0);
});

test('in a race B slows the car while it drifts: race input gives a brake with the drift (issue 709)', async () => {
  const { raceKeys } = await import('./race/input.mjs');
  const pad = { axes: [0, 0], buttons: Array.from({ length: 16 }, (_, i) => ({ pressed: i === 1, value: i === 1 ? 1 : 0 })) };
  const st = { steer: 0, gas: 0, brake: 0, still: 0, reversing: false };
  const fast = raceKeys(st, {}, pad, 25, 1 / 60).input, slow = raceKeys(st, {}, pad, .5, 1 / 60).input;
  assert.ok(fast.drift && fast.brake >= .5 && fast.throttle >= 0, JSON.stringify(fast));
  assert.ok(slow.drift && slow.brake === 0 && slow.throttle === 0, 'no reverse from B: ' + JSON.stringify(slow));
});
