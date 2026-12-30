import test from 'node:test';
import assert from 'node:assert/strict';
import { RACE_TUNES, PLAYER_TUNES, HOT_TUNE, CURRENT_TUNES, RACE_KEYS, activeTune, carClass, tuneParam, TUNE_START_METRE, QUICK_ROAD } from './tune.mjs';
import { raceKeys, createRaceKeysState, raceStick } from './input.mjs';
import { carLimits } from './car-step.mjs';
import { keyboardSteering } from '../keyboard-steering.mjs';
import { tireContactLimits } from '../landscape/driving-surface.mjs';
import { restingSuspension } from '../suspension.mjs';
import { CAR, makeCar } from '../../src/sim/car.ts';
import { BOOST } from './boost.mjs';
import { RACE_TURN_CAP, RACE_LATERAL_MARGIN, raceLateral, AERO_FROM } from '../../src/sim/race-driving.ts';

const dt = 1 / 60;

test('the race tunes: per-car order, inside the people-safety caps and the engine speed cap', () => {
  const { taxi, longshore, riptide } = RACE_TUNES;
  for (const t of [taxi, longshore, riptide, HOT_TUNE]) {
    assert.ok(t.lateral * RACE_LATERAL_MARGIN <= RACE_TURN_CAP, 'path turn inside 22 m/s^2');
    assert.ok(t.maxYaw <= 1.2 && t.maxSpeed <= CAR.quickCap);
    assert.ok(t.boostCeiling <= t.maxSpeed);
    assert.ok(t.brake >= 10 && t.trail >= .5 && t.trail < 1);
  }
  assert.equal(taxi.lateral, 17, 'the taxi keeps today\'s lateral limit');
  assert.ok(taxi.power < longshore.power && longshore.power < riptide.power);
  assert.ok(taxi.brake < longshore.brake && longshore.brake < riptide.brake);
  assert.ok(taxi.lateral < longshore.lateral && longshore.lateral < riptide.lateral);
  assert.ok(taxi.steer < riptide.steer && taxi.yaw < riptide.yaw);
  assert.ok(HOT_TUNE.lateral > taxi.lateral && HOT_TUNE.steer > taxi.steer && HOT_TUNE.brake > taxi.brake);
});

test('the physics pass: brakes 16 to 17 m/s^2 (hot 19 to 20), a quick launch that leaves the side grip, a side grip rising over 25 m/s inside the cap, the push', () => {
  for (const [key, t] of Object.entries(RACE_TUNES)) {
    assert.ok(t.brake >= 16 && t.brake <= 17, key + ' brake ' + t.brake);
    // (2026-12-24, the owner: 0 to 60 mph in 1.5 to 2 s: 1.6 to 1.8 g of drive that spends at most 0.4 of the side grip's ellipse)
    assert.ok(t.drive >= 16 && t.drive <= 17.5 && t.power >= 5 && t.driveUse <= .4 && t.steerCut > 0 && t.top < t.boostCeiling, key + ' quick');
    assert.equal(t.boostCeiling, BOOST.ceiling[key]);
    assert.equal(t.driftReward, 'push');
    // everything else is the tune as it was
    const { brake, drive, power, driveUse, steerCut, top, aero, driftReward, boostCeiling, maxSpeed, ...rest } = t,
      { brake: b0, power: p0, boostCeiling: oldCeiling, maxSpeed: oldMax, ...was } = CURRENT_TUNES[key];
    assert.deepEqual(rest, was);
  }
  assert.ok(HOT_TUNE.brake >= 19 && HOT_TUNE.brake <= 20);
  for (const t of [...Object.values(RACE_TUNES), HOT_TUNE]) {
    assert.equal(raceLateral(t, AERO_FROM), raceLateral({ ...t, aero: 0 }, AERO_FROM), 'no rise up to 25 m/s');
    for (const v of [30, 40, 54, t.maxSpeed]) {
      assert.ok(raceLateral(t, v) >= raceLateral({ ...t, aero: 0 }, v), 'never less grip');
      assert.ok(raceLateral(t, v) * RACE_LATERAL_MARGIN <= RACE_TURN_CAP + 1e-9, 'inside the people-safety cap at ' + v);
    }
  }
  const taxi = RACE_TUNES.taxi, flat = { ...taxi, aero: 0 };
  assert.ok(Math.abs(raceLateral(taxi, 35) / raceLateral(flat, 35) - 1.06) < 1e-9 && Math.abs(raceLateral(taxi, 45) / raceLateral(flat, 45) - 1.12) < 1e-9);
  for (const t of Object.values(CURRENT_TUNES)) assert.ok(t.aero === undefined && t.drive === undefined && t.driftReward === undefined, 'current: as before');
});

test('the player\'s car: the race tune with a much sharper turn, inside its own cap', () => {
  for (const [key, t] of Object.entries(PLAYER_TUNES)) {
    assert.ok(t.lateral >= 1.5 * RACE_TUNES[key].lateral && t.maxYaw > RACE_TUNES[key].maxYaw && t.steer > RACE_TUNES[key].steer);
    assert.equal(t.top, RACE_TUNES[key].top);
    for (const v of [15, 30, 54, t.maxSpeed]) assert.ok(raceLateral(t, v) * RACE_LATERAL_MARGIN <= t.turnCap + 1e-9, key + ' at ' + v);
  }
});

test('the owner\'s switch: ?tune=today|race|hot, and the race tune in race states only by default', () => {
  const p = (q) => new URLSearchParams(q);
  assert.equal(tuneParam(p('tune=race')), 'race');
  assert.equal(tuneParam(p('tune=hot')), 'hot');
  assert.equal(tuneParam(p('tune=today')), 'today');
  assert.equal(tuneParam(p('tune=current')), 'current');
  assert.equal(tuneParam(p('tune=fast')), null);
  assert.equal(tuneParam(p('')), null);
  assert.equal(activeTune(null, false, 'taxi'), null, 'outside a race the taxi drives as today');
  assert.equal(activeTune(null, true, 'taxi'), PLAYER_TUNES.taxi);
  assert.equal(activeTune(null, true, 'riptide-spider'), PLAYER_TUNES.riptide);
  assert.equal(activeTune(null, true, 'longshore-roadster'), PLAYER_TUNES.longshore);
  assert.equal(activeTune('today', true, 'taxi'), null, '?tune=today drives today\'s handling also in a race');
  assert.equal(activeTune('race', false, 'taxi'), PLAYER_TUNES.taxi);
  assert.equal(activeTune('hot', false, 'riptide-spider'), HOT_TUNE);
  assert.equal(activeTune('current', false, 'taxi'), CURRENT_TUNES.taxi, '?tune=current: the race tune before the physics pass');
  assert.equal(activeTune('current', true, 'riptide-spider'), CURRENT_TUNES.riptide);
  assert.equal(carClass('sedan'), 'taxi');
  assert.ok(TUNE_START_METRE > 2200 && TUNE_START_METRE < 2577, 'on Beach St before the corner pair at 2,637 and 2,847');
});

test('the race key map: a 20/s brake ramp, reverse after 0.3 s at a standstill, Shift is gas and boost with no kickdown, Space drifts', () => {
  let s = createRaceKeysState(), out;
  const ticks = [];
  for (let i = 1; i <= 10; i++) { ({ input: out, state: s } = raceKeys(s, { brake: true }, null, 20, dt)); ticks.push(out.brake); }
  // (drive notes 2026-11-29, item 4: was 12/s, full on the fifth tick, 0.083 s)
  assert.ok(ticks[1] < 1 && ticks[2] === 1, 'full brake on the third tick (0.05 s)');
  assert.equal(out.throttle, 0);
  s = createRaceKeysState();
  for (let i = 0; i < 17; i++) ({ input: out, state: s } = raceKeys(s, { brake: true }, null, 0, dt));
  assert.ok(out.brake > 0 && out.throttle === 0, 'still braking before 0.3 s');
  for (let i = 0; i < 3; i++) ({ input: out, state: s } = raceKeys(s, { brake: true }, null, 0, dt));
  assert.ok(out.throttle === -1 && out.brake === 0, 'then reverse');
  s = createRaceKeysState();
  for (let i = 0; i < 30; i++) ({ input: out, state: s } = raceKeys(s, { gas: true }, null, 10, dt));
  assert.ok(out.throttle === 1 && out.kickdown === false);
  // M3: Space is the drift button: it never brakes and never fires the old hand brake.
  ({ input: out } = raceKeys(createRaceKeysState(), { handbrake: true, right: true }, null, 20, dt));
  assert.ok(out.brake === 0 && out.handbrake === false && out.drift === true);
  // Shift is gas and the boost button; on a gamepad A or LB boosts, B or RB drifts (../pad-buttons.mjs).
  ({ input: out } = raceKeys(createRaceKeysState(), { gas: true, boost: true }, null, 20, dt));
  assert.ok(out.boost === true && out.drift === false && out.kickdown === false);
  const padRb = { axes: [0], buttons: Object.assign([], { 5: { value: 1 } }) }, padLb = { axes: [0], buttons: Object.assign([], { 4: { pressed: true, value: 1 } }) };
  assert.equal(raceKeys(createRaceKeysState(), {}, padRb, 20, dt).input.drift, true);
  assert.equal(raceKeys(createRaceKeysState(), {}, padRb, 20, dt).input.brake, 0);
  assert.equal(raceKeys(createRaceKeysState(), {}, padLb, 20, dt).input.boost, true);
  const padA = { axes: [0], buttons: Object.assign([], { 0: { pressed: true, value: 1 } }) }, padB = { axes: [0], buttons: Object.assign([], { 1: { pressed: true, value: 1 } }) };
  ({ input: out } = raceKeys(createRaceKeysState(), {}, padA, 20, dt)); assert.ok(out.boost === true && out.drift === false && out.brake === 0);
  // (owner, 2026-12-28, issue 709: "B should probably brake and drift": off the gas B brakes as it drifts; on the gas it only drifts)
  ({ input: out } = raceKeys(createRaceKeysState(), {}, padB, 20, dt)); assert.ok(out.drift === true && out.boost === false && out.brake > 0);
  const padBGas = { axes: [0], buttons: Object.assign([], { 1: { pressed: true, value: 1 }, 7: { pressed: true, value: 1 } }) };
  ({ input: out } = raceKeys(createRaceKeysState(), {}, padBGas, 20, dt)); assert.ok(out.drift === true && out.brake === 0);
  for (const pad of [padA, padB]) { ({ input: out } = raceKeys(createRaceKeysState(), { quiet: true }, pad, 20, dt)); assert.ok(!out.boost && !out.drift, 'the press that closed a card drives nothing'); }
  // Gamepad: LT wins over RT; the stick has an inner deadzone and a 1.5 response.
  const pad = { axes: [.5], buttons: Object.assign([], { 6: { value: .8 }, 7: { value: 1 } }) };
  ({ input: out } = raceKeys(createRaceKeysState(), {}, pad, 20, dt));
  assert.ok(out.throttle === 0 && out.brake > .7);
  assert.equal(raceStick(.08), 0);
  assert.ok(Math.abs(raceStick(.5) - Math.pow(.4 / .85, 1.5)) < 1e-12 && raceStick(1) === 1 && raceStick(-1) === -1);
  // Keyboard wind and unwind are quicker in a race.
  const wind = (rates) => { let v = 0, n = 0; while (v < .999 && n < 100) { v = keyboardSteering(v, 1, 30, dt, rates); n++; } return n; };
  assert.ok(wind(RACE_KEYS) < wind(undefined));
});

test('car-step: with no tune the limits are main.js\'s inline ones; with a tune the race field is set and kickdown is off', () => {
  const car = { ...makeCar(0, 0, 0), speed: 20 }, susp = restingSuspension([0, 0, 0, 0]), wheels = ['pavement', 'pavement', 'pavement', 'pavement'];
  // The block main.js ran inline before M2, and the road tyres of a hand-driven car.
  const inline = (manual, handbrake, kickdown, ride) => {
    const l = tireContactLimits(car, susp, wheels, .3);
    l.serviceBrake = !(manual && handbrake);
    l.quickReverse = manual;
    l.arcadeCab = l.quickReverse;
    if (manual) { l.roadTyres = true; l.quick = QUICK_ROAD; } // (since 2026-12-24)
    if (kickdown) l.kickdown = true;
    if (ride) { if (!ride.family) l.kickdown = true; l.capacity = l.capacity.map(n => n * (ride.drive?.grip ?? 1)); }
    return l;
  };
  for (const manual of [true, false]) for (const handbrake of [true, false]) for (const kickdown of [true, false]) for (const ride of [null, { family: false, drive: { grip: 1.18 } }, { family: true, drive: { grip: .9 } }])
    assert.deepEqual(carLimits(car, susp, wheels, .3, { manual, handbrake, kickdown, ride }), inline(manual, handbrake, kickdown, ride));
  const raced = carLimits(car, susp, wheels, .3, { manual: true, handbrake: true, kickdown: true, ride: { family: false, drive: { grip: 1.18 } }, tune: RACE_TUNES.riptide });
  assert.equal(raced.race, RACE_TUNES.riptide);
  assert.equal(raced.kickdown, false);
  assert.equal(raced.serviceBrake, true, 'M3: the drift button is never the hand brake in a race');
  // (drive notes 2026-11-29, item 4: a race car grips as in the dry in every weather; the wet film's 12% is not taken)
  assert.deepEqual(raced.capacity, tireContactLimits(car, susp, wheels, 0).capacity, 'the tune sets the grip, not the sports car scale or the wet film');
  assert.ok(raced.capacity[0] > tireContactLimits(car, susp, wheels, .3).capacity[0]);
});
