// node --test waterfront/trainer/speed.spec-node.mjs
// The game's speed by effort and the race pace against the field (owner, 2026-12-29, riding: about 100 mph at 200 W and
// 150 mph at 400 W; Natalie "at 150 watts ... should be going like 100"; 130 W showed 90 mph down a steep block; later the same
// evening: "a nice log or exponential ... when they're going 600, 700 watts, they're going like 150 or 180 or 200").
import test from 'node:test';
import assert from 'node:assert/strict';
import { EFFORT, effortSpeed, effortTarget, hillShare, refWatts, steadySpeed, CAR_GEARS, DEFAULT_GEAR } from './ride.mjs';
import { raceTop, RACE_PACE } from './race-pace.mjs';

const mph = (v) => v * 2.23694;

test('by effort, with no FTP set: 200 W is about 100 mph, 400 W about 150 mph, 600 to 700 W 170 to 200 mph, 150 W about 85 mph', () => {
  const ref = refWatts(0);
  assert.ok(mph(effortSpeed(200, ref)) >= 98 && mph(effortSpeed(200, ref)) <= 115, `200 W: ${mph(effortSpeed(200, ref)).toFixed(0)} mph`);
  assert.ok(mph(effortSpeed(400, ref)) >= 145 && mph(effortSpeed(400, ref)) <= 158, `400 W: ${mph(effortSpeed(400, ref)).toFixed(0)} mph`);
  for (const w of [600, 700]) assert.ok(mph(effortSpeed(w, ref)) >= 170 && mph(effortSpeed(w, ref)) <= 200, `${w} W: ${mph(effortSpeed(w, ref)).toFixed(0)} mph`);
  assert.ok(mph(effortSpeed(150, ref)) >= 78 && mph(effortSpeed(150, ref)) <= 92, `150 W: ${mph(effortSpeed(150, ref)).toFixed(0)} mph`);
  assert.equal(effortSpeed(0, ref), 0);
});
test('easy pedalling is slow: the speed climbs steeply up to the hard watts (25 W was about 60 mph on 2026-12-30)', () => {
  const ref = refWatts(0), at = (w) => mph(effortSpeed(w, ref));
  assert.ok(at(25) >= 8 && at(25) <= 16, `25 W: ${at(25).toFixed(0)} mph`);
  assert.ok(at(50) <= 30, `50 W: ${at(50).toFixed(0)} mph`);
  assert.ok(at(100) >= 40 && at(100) <= 58, `100 W: ${at(100).toFixed(0)} mph`);
  assert.ok(Math.abs(at(ref) - 100) < 0.5, 'still 100 mph at the hard watts');
});
test('by effort it scales to the rider: a 150 W rider with a 150 W FTP goes as fast as a 300 W one with 300', () => {
  assert.ok(Math.abs(effortSpeed(150, refWatts(150)) - effortSpeed(300, refWatts(300))) < 0.2);
  assert.ok(mph(effortSpeed(150, refWatts(150))) > 100, 'flat out at her FTP is past 100 mph');
});
test('more watts is always faster, and never past 200 mph', () => {
  let last = 0;
  for (let w = 20; w <= 1200; w += 20) {
    const v = effortSpeed(w, 175);
    assert.ok(v >= last - 1e-9, `${w} W slower than ${w - 20} W`);
    assert.ok(v <= EFFORT.most + 1e-9);
    last = v;
  }
});
test('hills slow a climb and quicken a descent, but no descent runs away (130 W was 90 mph down a steep block)', () => {
  const flat = effortSpeed(130, 175);
  assert.ok(effortSpeed(130, 175, 0.08) < flat * 0.8, 'a climb is slower');
  assert.ok(effortSpeed(130, 175, 0.2) > flat * 0.5, 'a steep climb is no crawl');
  for (const g of [-0.04, -0.08, -0.12]) assert.ok(effortSpeed(130, 175, g) <= flat * 1.25, `${g * 100} %: ${mph(effortSpeed(130, 175, g)).toFixed(0)} mph`);
  assert.equal(hillShare(0, 200), 1);
});
test('the speed asked for rises at once and coasts down when the legs stop', () => {
  assert.equal(effortTarget(10, 30, 1 / 60), 30);
  const t = effortTarget(30, 0, 1);
  assert.ok(t < 30 && t > 25, 'coasts, not a brake');
  assert.equal(effortTarget(1, 0, 1), 0);
});
test('the race pace is the effort speed times the course pace, capped; NOS fires only when pushing', () => {
  assert.ok(Math.abs(raceTop(200, 175) - effortSpeed(200, 175)) < 1e-9);
  assert.ok(raceTop(250, 175, { pace: 1.05 }) > raceTop(250, 175));
  assert.ok(raceTop(2000, 175, { pace: 1.1 }) <= RACE_PACE.most);
  assert.ok(RACE_PACE.push > 1);
});
test('effort is the default game speed; the old gears are still there', () => {
  assert.equal(DEFAULT_GEAR, 'effort');
  assert.equal(CAR_GEARS.effort, 0);
  assert.deepEqual([CAR_GEARS.real, CAR_GEARS.quick, CAR_GEARS.rocket], [1, 2, 3]);
  // (the bike's own speed is untouched: the ride card and the log still read it)
  assert.ok(steadySpeed(250) > 10 && steadySpeed(250) < 11);
});

test('an easing rider coasts down: the old target never pulls the car up past its own speed', () => {
  // (MacBook test 2026-12-30: 120 W after a harder effort, the car went 70 -> 95 mph chasing a target fading from 114 mph)
  const mph = 1 / 2.237;
  let target = 114 * mph, car = 70 * mph;
  target = effortTarget(target, 66 * mph, 1 / 60, car);
  assert.ok(target <= car + 1e-9, `target ${(target / mph).toFixed(1)} mph stays at or under the car's 70 mph`);
  assert.ok(target >= 66 * mph, 'and never under the new watts\' speed');
  assert.equal(effortTarget(10, 30, 1 / 60, 5), 30, 'a car under the watts\' speed is still asked up to it');
  assert.equal(effortTarget(30, 0, 1 / 60), 30 - EFFORT.coast / 60, 'without a car speed the fade is as before');
});
