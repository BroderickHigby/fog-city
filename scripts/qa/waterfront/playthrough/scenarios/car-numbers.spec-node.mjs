import assert from 'node:assert/strict';
import test from 'node:test';
import { FEET, from, levelled, lineOf, MPH, ROAD, scenario, secondsTo, stopFrom, topSpeed } from './car-numbers.mjs';

/** Notes of a car that speeds up at `a` m/s² to `top` once the gas goes down at step `press`, or brakes at -a. */
function notes({ a = 14, top = 60, press = 30, n = 600, v = 0, pedal = 'gas' }) {
  const out = [];
  let s = 0;
  for (let k = 0; k < n; k++) {
    const down = k >= press ? 1 : 0;
    out.push([1000 + k, v, s, 0, 3, 0, 0, pedal === 'gas' ? down : 0, pedal === 'brake' ? down : 0]);
    if (down) v = pedal === 'gas' ? Math.min(top, v + a / 60) : Math.max(0, v - a / 60);
    s += v / 60;
  }
  return out;
}

test('0 to 60 counts from the press of the gas, not from the first note', () => {
  const at = (press) => secondsTo(notes({ press }), 60 / MPH);
  assert.ok(Math.abs(at(30) - 60 / MPH / 14) < .02, `${at(30)}`);
  assert.equal(at(30).toFixed(6), at(200).toFixed(6));
  assert.equal(secondsTo(notes({ top: 20 }), 60 / MPH), null, 'a car that never gets there has no time');
  assert.deepEqual(from(notes({ press: 1e9 }), 7), []);
});

test('the way to a stop counts from the press of the brake', () => {
  const v = 100 / MPH, r = stopFrom(notes({ a: 20, press: 40, v, pedal: 'brake' }));
  assert.ok(Math.abs(r.metres - v * v / 40) < .6, `${r.metres}`);
  assert.ok(Math.abs(r.speed - v) < 1e-9);
  assert.ok(r.metres * FEET < 170, 'two g of brake is inside the limit');
  assert.equal(stopFrom(notes({ a: 2, press: 40, v, pedal: 'brake', n: 200 })).metres, null, 'a car that still rolls has no way');
});

test('a top speed holds for a quarter of a second', () => {
  const run = notes({ top: 60 });
  run[400] = run[400].with(1, 90); // (one step over a bump)
  assert.equal(topSpeed(run).speed, 60);
  assert.equal(levelled(run), true);
  assert.equal(levelled(notes({ a: 5, n: 300, top: 60 })), false, 'it still speeds up');
});

test('the road runs from its south end to its north end, and a lane lies right of its middle', () => {
  const a = lineOf(ROAD), b = lineOf(ROAD, Math.hypot(ROAD.to[0] - ROAD.from[0], ROAD.to[1] - ROAD.from[1])), lane = lineOf(ROAD, 0, 3);
  assert.ok(Math.hypot(b.x - ROAD.to[0], b.z - ROAD.to[1]) < 1e-6);
  assert.ok(a.heading < 0 && a.heading > -.2, 'a little west of north');
  assert.ok(lane.x > a.x + 2.9, 'right of a car that drives north is east');
});

test('every measured step names its task of the board', async () => {
  const seen = [];
  await scenario.run({ step: async (name, fn, options) => { seen.push([name, options?.task]); return { ok: true }; }, eval: async () => true });
  assert.deepEqual(seen.slice(1).map(([, task]) => task), ['FOG-72', 'FOG-16', 'FOG-16', 'FOG-4', 'FOG-4']);
});
