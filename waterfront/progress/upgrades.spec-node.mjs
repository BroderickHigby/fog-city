// LC_ALL=C node --test waterfront/progress/upgrades.spec-node.mjs
// The taxi upgrades: with none bought the race tune and the feel harness are untouched; with all
// three the people caps hold, the stop from 100 km/h is about 5 % shorter, the meter holds nine bottles
// and a drift fills it a quarter faster; a board run races the stock car.
import assert from 'node:assert/strict';
import test from 'node:test';
import { upgradedTune, isBoardRun } from './upgrades.mjs';
import { RACE_TUNES } from '../race/tune.mjs';
import { measure } from '../race/feel.mjs';
import { createRaceCar, stepRaceCar } from '../race/race-car.mjs';
import { gainBoost, pipsReady, BOOST } from '../race/boost.mjs';
import { UPGRADES } from './catalog.mjs';

const ALL = UPGRADES.map((u) => u.id);
const stock = RACE_TUNES.taxi;
const up = upgradedTune(stock, ALL);
const base = await measure('race', { withCity: false });
const none = await measure('race', { withCity: false, tune: upgradedTune(stock, []) });
const all = await measure('race', { withCity: false, tune: up });

test('none bought: the same tune object, and the feel harness gives the same numbers', () => {
  assert.equal(upgradedTune(stock, []), stock);
  assert.equal(upgradedTune(stock, ['not-an-upgrade']), stock);
  assert.deepEqual(none, base);
});

test('all bought: the people caps hold (22 m/s^2, 1.2 rad/s), no velocity jump past the dodge bound', () => {
  assert.ok(all.safety.maxPathTurn <= 22, String(all.safety.maxPathTurn));
  assert.ok(all.safety.maxPathYaw <= 1.2, String(all.safety.maxPathYaw));
  assert.ok(all.safety.maxDv <= all.safety.dodgeDvBound);
  assert.equal(all.reach.outside, 0);
  assert.ok(all.same);
});

test('better brakes: the stop from 100 km/h is about 5 % shorter; the stock tune is not touched', () => {
  const ratio = all.stops['27.8'].metres / base.stops['27.8'].metres;
  assert.ok(ratio > .93 && ratio < .97, String(ratio));
  assert.equal(stock.brake, 16.5);
  assert.equal(up.drive, stock.drive, 'the drive limit (and boost thrust) stays');
});

test('the larger tank holds nine bottles; the drift refill pays a quarter more', () => {
  let rc = createRaceCar(0);
  const car = { speed: 20, lateral: 0, heading: 0, sinceContact: 9 };
  rc = stepRaceCar(rc, up, { drift: false, boost: false, steer: 0, throttle: 1, brake: 0 }, car, 1 / 60).raceCar;
  rc = { ...rc, boost: gainBoost(rc.boost, 400, 'cell') };
  assert.equal(rc.boost.units, BOOST.max + BOOST.pip);
  assert.equal(pipsReady(rc.boost), 9);
  const plain = { ...createRaceCar(0) };
  assert.equal(gainBoost(plain.boost, 400, 'cell').units, BOOST.max);
  // (one second of a held drift, driven through the race car: the upgraded meter gets 1.25 x the units)
  const filled = (tune) => {
    let c = createRaceCar(0);
    const sliding = { speed: 22 * Math.cos(.49), lateral: -22 * Math.sin(.49), heading: 0, sinceContact: 600 };
    for (let i = 0; i < 60; i++) c = stepRaceCar(c, tune, { drift: true, boost: false, steer: i < 3 ? 1 : 0, throttle: 1, brake: 0 }, sliding, 1 / 60).raceCar;
    assert.equal(c.drift.phase, 'drift');
    return c.boost.units;
  };
  const plainUnits = filled(stock), moreUnits = filled(upgradedTune(stock, ['drift-refill']));
  assert.ok(plainUnits > 5 && plainUnits < BOOST.max, 'a drift fills the stock meter: ' + plainUnits);
  assert.ok(Math.abs(moreUnits / plainUnits - 1.25) < 1e-9, moreUnits + ' / ' + plainUnits);
});

test('a board run (?board=1, or a daily shift that says so) races the stock car', () => {
  assert.equal(upgradedTune(stock, ALL, { stock: true }), stock);
  assert.equal(isBoardRun(new URLSearchParams('board=1'), null), true);
  assert.equal(isBoardRun(new URLSearchParams(''), null), false);
  assert.equal(isBoardRun(new URLSearchParams(''), { active: () => true }), true);
  assert.equal(isBoardRun(new URLSearchParams(''), { active: () => { throw new Error('x'); } }), false);
});
