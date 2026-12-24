// The cargo's temperature: exact steps (one long step is many short ones), it settles where settlesAt says, the starter
// is happy at a steady drive in the middle of the city and not standing in the sun or on the breezy waterfront, the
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

test('the starter: in its band at 31 mph in the middle of the city, sour standing in the sun, asleep on the breezy bay', () => {
  const band = CARGO.dough.band;
  const middle = settlesAt('dough', env('financial-district-south-beach', false, 14));
  assert.ok(middle > band[0] && middle < band[1], 'middle at 31 mph: ' + toF(middle).toFixed(1) + ' °F');
  assert.equal(zoneOf('dough', settlesAt('dough', env('financial-district-south-beach', false, 0))), 'sour', 'standing in the middle\u2019s sun for good');
  assert.equal(zoneOf('dough', settlesAt('dough', env('south-of-market', false, 0))), 'ruined', 'standing in the sun of South of Market for good');
  const standing = hold('dough', env('financial-district-south-beach', false, 0), 240);
  assert.equal(zoneOf('dough', standing.t), 'sour', 'four minutes standing in the sun: ' + toF(standing.t).toFixed(1));
  const bay = settlesAt('dough', env('financial-district-south-beach', true, 14));
  assert.ok(bay < band[0], 'on the Embarcadero at 31 mph: ' + toF(bay).toFixed(1) + ' °F');
  const mission = settlesAt('dough', env('mission', false, 14));
  assert.ok(mission > band[1], 'the Mission at 31 mph: ' + toF(mission).toFixed(1) + ' °F');
  const fogBelt = settlesAt('dough', env('outer-richmond', false, 14));
  assert.ok(fogBelt < band[0], 'the fog belt');
  // faster is cooler, slower warmer: the speed is the player's own dial
  assert.ok(settlesAt('dough', env('south-of-market', false, 25)) < settlesAt('dough', env('south-of-market', false, 10)));
  // a stop at a light (20 s) costs less than a degree (°C)
  const s = startCargo('dough', middle);
  stepCargo(s, env('financial-district-south-beach', false, 0), 20 * 60);
  assert.ok(s.t - middle > 0.3 && s.t - middle < 1, 'a light: +' + (s.t - middle).toFixed(2));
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
  assert.deepEqual([50, 66, 72, 77, 82, 90, 100].map((f) => zoneOf('dough', F(f))), ['ruined', 'asleep', 'cold', 'good', 'warm', 'sour', 'ruined']);
  assert.deepEqual([60, 85, 95, 110].map((c) => zoneOf('bricks', c)), ['cool', 'warm', 'throttle', 'ruined']);
  assert.equal(zoneOf('dough', NaN), null);
  assert.equal(isGood('dough', F(77)), true);
  assert.equal(isGood('dough', F(81)), false);
  assert.equal(isGood('bricks', 89.9), true);
  assert.equal(isGood('bricks', 90.1), false);
  assert.deepEqual([80, 90, 91, 95.5, 104, 200].map(utilization), [100, 100, 96, 78, 44, 40]);
  assert.deepEqual([3, 1, 0, -1, -3, NaN].map(trendArrow), ['\u25b2\u25b2', '\u25b2', '\u25b6', '\u25bc', '\u25bc\u25bc', '\u25b6']);
  // the trend follows the cargo: warming in the sun, cooling at speed on the bay
  const s = startCargo('dough');
  stepCargo(s, { air: 19, sun: 0.85, speed: 0 }, 600);
  assert.equal(trendArrow(s.rate), '\u25b2');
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
