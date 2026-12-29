// A car never stays on its side or roof (drive notes 2026-11-29, item 1): no wheel is carried far above
// the others (SUPPORT_SPAN), and a body past RIGHTING.from turns back toward its wheels within 1 s.
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeCar } from '../src/sim/car.ts';
import { restingSuspension, stepCurb, wheelSupports, SUPPORT_SPAN, RIGHTING } from './suspension.mjs';
import { DT } from './journey.mjs';

const deg = (r) => (r * 180) / Math.PI;
/** 15 m/s north over a contact that rises row by row (0.44 m a row, 0.8 m deep) on the right side only, as the Aquatic Park seating did. */
function seating(span) {
  let s = restingSuspension(), before = { ...makeCar(0, 0, 0), speed: 15 }, worst = 0;
  const contact = (x, z) => (x > 0.3 ? Math.min(4.8, Math.max(0, Math.floor((-z - 10) / 0.8)) * 0.44) : 0);
  for (let i = 1; i <= 120; i++) {
    const car = { ...before, z: before.z - before.speed * DT };
    ({ suspension: s } = stepCurb(car, s, span ? contact : (x, z) => contact(x, z), DT, before));
    worst = Math.max(worst, Math.abs(deg(s.roll)));
    before = car;
  }
  return { worst, supports: s.supports };
}

test('wheel supports: none stands more than SUPPORT_SPAN over the lowest; a kerb or a deck is untouched', () => {
  const car = makeCar(0, 0, 0);
  const sup = wheelSupports(car, (x) => (x > 0 ? 3 : 0));
  assert.ok(Math.max(...sup) - Math.min(...sup) <= SUPPORT_SPAN + 1e-9, JSON.stringify(sup));
  assert.deepEqual(wheelSupports(car, (x) => (x > 0 ? 0.16 : 0)), [0, 0.16, 0, 0.16]);
  assert.deepEqual(wheelSupports(car, () => 2.4), [2.4, 2.4, 2.4, 2.4]);
});

test('driving along seating rows that rise 4.8 m on one side rolls the body no more than 46 degrees (was 96)', () => {
  const r = seating(true);
  // (36 on the soft springs before 2026-12-24: the firm body follows the rows under its wheels more closely)
  assert.ok(r.worst < 46, 'roll ' + r.worst.toFixed(1));
});

test('a body knocked to 90 degrees (and to 80 nose-down) is back within 35 degrees in 1 s and upright soon after', () => {
  for (const [roll, pitch] of [[Math.PI / 2, 0], [-Math.PI / 2, 0], [0, -1.4]]) {
    let s = { ...restingSuspension(), roll, pitch, spring: [0, pitch, roll], atRest: false };
    const car = makeCar(0, 0, 0);
    let t = 0;
    for (; t < 3 * 60 && (Math.abs(s.roll) > RIGHTING.from || Math.abs(s.pitch) > RIGHTING.from); t++) ({ suspension: s } = stepCurb(car, s, () => 0, DT, car));
    assert.ok(t * DT <= 1, 'past ' + deg(RIGHTING.from).toFixed(0) + ' degrees for ' + (t * DT).toFixed(2) + ' s');
    let swing = 0;
    for (let i = 0; i < 60; i++) { ({ suspension: s } = stepCurb(car, s, () => 0, DT, car)); swing = Math.max(swing, -Math.sign(roll || pitch) * (roll ? s.roll : s.pitch)); }
    assert.ok(Math.abs(s.roll) < 0.02 && Math.abs(s.pitch) < 0.02, 'upright 1 s later ' + deg(s.roll).toFixed(1) + ' ' + deg(s.pitch).toFixed(1));
    assert.ok(swing < 0.01, 'no swing the other way ' + deg(swing).toFixed(1));
  }
});
