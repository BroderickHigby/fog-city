// The cargo's temperature: exact steps (one long step is many short ones), it settles where settlesAt says, the starter
// is happy at a steady drive in the middle of the city, warms at a stop and cools in a sprint in every weather, the
// chips heat standing still and cool at speed and take a knock from hard driving, and the weather's lift keeps each
// belt where a clear afternoon has it.
import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_WEATHER, WEATHER, climate, toF } from './climate.mjs';
import { BALANCE_AT, CARGO, isGood, settlesAt, startCargo, stepCargo, trendArrow, utilization, weatherLift, zoneOf } from './thermal.mjs';

const env = (district, breezy, speed, weather = 'clear', more = {}) => {
  const c = climate(district, breezy, weather);
  return { air: c.air, sun: c.sun, wind: c.wind, speed, lift: weatherLift('dough', weather, c.belt), ...more };
};
const hold = (id, e, seconds, at = null) => { const s = startCargo(id, at); for (let i = 0; i < seconds; i++) stepCargo(s, e, 60); return s; };

test('a step is exact: a minute at once is 3,600 ticks one by one, and the cargo settles where settlesAt says', () => {
  for (const id of ['dough', 'bricks']) {
    const e = { air: 19, sun: 0.85, wind: 0, speed: 12, lift: 0 };
    const a = startCargo(id), b = startCargo(id);
    stepCargo(a, e, 3600);
    for (let i = 0; i < 3600; i++) stepCargo(b, e, 1);
    assert.ok(Math.abs(a.t - b.t) < 1e-9, id + ' ' + a.t + ' ' + b.t);
    const far = startCargo(id);
    stepCargo(far, e, 60 * 60 * 60);
    assert.ok(Math.abs(far.t - settlesAt(id, e)) < 1e-6, id);
    // (no ticks, no change; the state is plain JSON)
    const c = startCargo(id); stepCargo(c, e, 0);
    assert.equal(c.t, CARGO[id].start);
    assert.deepEqual(JSON.parse(JSON.stringify(a)), a);
  }
  assert.equal(startCargo('nothing'), null);
  assert.equal(startCargo('dough', 30).t, 30);
});

test('the starter: the throttle is its thermostat, in every weather: 35 mph holds it, a stop warms it, a sprint cools it', () => {
  const band = CARGO.dough.band, middle = 'financial-district-south-beach';
  assert.ok(CARGO.dough.start > band[0] && CARGO.dough.start < band[1], 'it starts in its band');
  for (const weather of Object.keys(WEATHER)) {
    const at = (speed, breezy = false) => settlesAt('dough', env(middle, breezy, speed, weather));
    assert.equal(zoneOf('dough', at(17)), 'good', weather + ' at 38 mph: ' + toF(at(17)).toFixed(1) + ' °F');
    assert.ok(at(30) < at(17) - 1 && at(8) > at(17) + 2, weather + ': faster is cooler, slower is warmer');
    // standing still: out of its band within half a minute, and it moves within seconds
    const s = hold('dough', env(middle, false, 0, weather), 5);
    assert.ok(toF(s.t) - toF(CARGO.dough.start) > 0.6, weather + ': five seconds standing: +' + (toF(s.t) - toF(CARGO.dough.start)).toFixed(1) + ' °F');
    assert.equal(zoneOf('dough', hold('dough', env(middle, false, 0, weather), 30).t), 'warm', weather);
    // a red light (12 s) is no harm to a starter in the middle of its band
    assert.equal(zoneOf('dough', hold('dough', env(middle, false, 0, weather), 12).t), 'good', weather);
    // and 45 mph brings a warm one back within half a minute
    const back = startCargo('dough', band[1] + 0.8);
    for (let i = 0; i < 30; i++) stepCargo(back, env(middle, false, 20, weather), 60);
    assert.equal(zoneOf('dough', back.t), 'good', weather + ': back at ' + toF(back.t).toFixed(1) + ' °F');
  }
  // the districts and the breeze keep their say: the bay is cold, the Mission hot
  const mid = settlesAt('dough', env(middle, false, 17));
  assert.ok(settlesAt('dough', env(middle, true, 17)) < mid - 1.5, 'on the Embarcadero');
  assert.ok(settlesAt('dough', env('mission', false, 17)) > band[1], 'the Mission');
  assert.ok(settlesAt('dough', env('outer-richmond', false, 17)) < band[0], 'the fog belt');
});

test('the chips: hotter standing still, cooler at speed, a knock for hard driving, a crash and a hard landing', () => {
  const still = startCargo('bricks'); stepCargo(still, { air: 19, sun: 0.85, wind: 0, speed: 0 }, 60);
  assert.ok(still.t - CARGO.bricks.start > 0.25 && still.t - CARGO.bricks.start < 0.45, 'a second standing: ' + (still.t - CARGO.bricks.start).toFixed(2));
  assert.ok(settlesAt('bricks', { air: 19, sun: 0.85, wind: 0, speed: 0 }) > CARGO.bricks.ruin, 'standing still for good: shutdown');
  assert.ok(settlesAt('bricks', { air: 17.5, sun: 0.85, wind: 6, speed: 20 }) < CARGO.bricks.warm, 'on the breezy bay at 45 mph');
  const smooth = startCargo('bricks'), hard = startCargo('bricks');
  const cruise = { air: 21, sun: 1, wind: 0, speed: 12 };
  // (rolling to a stop at 6 m/s², or speeding up at full throttle, takes no knock; a full stop from 15 m/s at the full
  // brake, 16 m/s², does)
  const roll = startCargo('bricks'), fast = startCargo('bricks');
  stepCargo(smooth, { ...cruise, accel: -6 }, 150);
  stepCargo(roll, cruise, 150);
  assert.equal(smooth.knocks, 0);
  assert.ok(Math.abs(smooth.t - roll.t) < 1e-12);
  stepCargo(fast, { ...cruise, accel: 25 }, 36);
  assert.equal(fast.knocks, 0);
  for (let k = 0; k < 9; k++) stepCargo(hard, { ...cruise, accel: -16 }, 6);
  stepCargo(hard, { ...cruise, accel: -16 }, 2.25);
  const knock = hard.knocks;
  assert.ok(Math.abs(knock - CARGO.bricks.knock.perBrake * 15) < 1e-9, 'a full stop from 15 m/s: +' + knock.toFixed(2));
  assert.ok(knock > 1.5 && knock < 2.5, 'a hard stop shows on the card: +' + knock.toFixed(2) + ' \u00b0C');
  const hit = startCargo('bricks'), base = startCargo('bricks');
  stepCargo(hit, { ...cruise, hits: 1, landing: 5 }, 1);
  stepCargo(base, cruise, 1);
  assert.ok(Math.abs(hit.t - base.t - (CARGO.bricks.knock.hit + CARGO.bricks.knock.perLanding * 2)) < 1e-9);
  // the dough takes no knock
  const d1 = startCargo('dough'), d2 = startCargo('dough');
  stepCargo(d1, { ...cruise, accel: -16, hits: 3, landing: 9 }, 60);
  stepCargo(d2, cruise, 60);
  assert.equal(d1.t, d2.t);
});

test('zones, the band, utilization and the arrow', () => {
  const F = (f) => ((f - 32) * 5) / 9;
  assert.deepEqual([50, 66, 72, 77, 83, 90, 100].map((f) => zoneOf('dough', F(f))), ['ruined', 'asleep', 'cold', 'good', 'warm', 'sour', 'ruined']);
  assert.deepEqual([60, 85, 95, 110].map((c) => zoneOf('bricks', c)), ['cool', 'warm', 'throttle', 'ruined']);
  assert.equal(zoneOf('dough', NaN), null);
  assert.equal(isGood('dough', F(77)), true);
  assert.equal(isGood('dough', F(82)), false);
  assert.equal(isGood('dough', F(73)), false);
  assert.equal(isGood('bricks', 89.9), true);
  assert.equal(isGood('bricks', 90.1), false);
  assert.deepEqual([80, 90, 91, 95.5, 104, 200].map(utilization), [100, 100, 96, 78, 44, 40]);
  assert.deepEqual([7, 2, 0, -2, -7, NaN].map(trendArrow), ['\u25b2\u25b2', '\u25b2', '\u25b6', '\u25bc', '\u25bc\u25bc', '\u25b6']);
  // the trend follows the cargo: warming in the sun, cooling at speed on the bay
  const s = startCargo('dough');
  stepCargo(s, { air: 19, sun: 0.85, speed: 0 }, 600);
  assert.ok(trendArrow(s.rate).startsWith('\u25b2'));
  for (let i = 0; i < 20; i++) stepCargo(s, { air: 16, sun: 0, wind: 6, speed: 25 }, 60);
  assert.ok(trendArrow(s.rate).startsWith('\u25bc'));
});

test('the weather\u2019s lift: none on a clear day; each belt\u2019s reference settles where a clear afternoon has it', () => {
  for (const id of ['dough', 'bricks']) {
    assert.equal(weatherLift(id, DEFAULT_WEATHER, 'middle'), 0);
    for (const w of Object.keys(WEATHER)) {
      for (const belt of ['west', 'middle', 'east']) {
        const lift = weatherLift(id, w, belt);
        assert.ok(lift >= 0 && lift < 16, id + ' ' + w + ' ' + belt + ' ' + lift);
        const district = BALANCE_AT[belt];
        const at = (weather, l) => settlesAt(id, { ...climate(district, false, weather), speed: BALANCE_AT.speed, lift: l });
        assert.ok(Math.abs(at(w, lift) - at('clear', 0)) <= 0.06, id + ' ' + w + ' ' + belt);
      }
    }
    assert.ok(weatherLift(id, 'night', 'middle') > weatherLift(id, 'morning', 'middle'), 'the night is the coolest');
  }
  assert.equal(weatherLift('nothing', 'night'), 0);
  assert.equal(weatherLift('dough', 'night', 'nowhere'), 0);
});
