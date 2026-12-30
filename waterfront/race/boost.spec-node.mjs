// Race Dax M3: the boost meter, the launch, slipstream and near misses (race plan 2.4 and 2.1).
import test from 'node:test';
import assert from 'node:assert/strict';
import { BOOST, createBoost, stepBoost, gainBoost, firing, pipsReady, createLaunch, stepLaunch, LAUNCH, inSlipstream, nearMisses, boxGap } from './boost.mjs';
import { catchUpUnits, cellLine, CATCH_UP } from './boost.mjs';

const dt = 1 / 60;
/** Steps the meter with a press pattern; returns the thrust per tick and the final meter. */
function run(b, press, ticks) {
  const thrust = [];
  for (let i = 0; i < ticks; i++) { const r = stepBoost(b, press(i), dt); b = r.boost; thrust.push(r.thrust); }
  return { b, thrust };
}

test('the meter: eight bottles of 25, every one usable, gains by source', () => {
  let b = createBoost(0);
  assert.equal(pipsReady(b), 0);
  b = gainBoost(b, 25, 'cell');
  b = gainBoost(b, 10, 'drift');
  assert.equal(pipsReady(b), 1);
  b = gainBoost(b, 100, 'gold');
  assert.equal(pipsReady(b), 5, 'a gold bottle is four more');
  b = gainBoost(b, 100, 'gold');
  assert.equal(b.units, BOOST.max);
  assert.deepEqual(b.gained, { cell: 25, drift: 10, gold: 165 });
  // (owner, 2026-12-24: "if I have 8 bottles, shouldn't I be able to use all 8")
  assert.equal(run(b, (i) => i % 121 === 0, 121 * 12).b.bursts, 8);
});

// (owner, 2026-12-25: "boost needs to last longer". It was 1.0 s.)
test('one fresh press fires one burst: a bottle lasts 2.0 s, with the strongest punch in the first 0.3 s', () => {
  const { b, thrust } = run(createBoost(100), (i) => i === 0, 180);
  assert.equal(b.bursts, 1);
  assert.ok(Math.abs(b.units - 75) < 1e-9, String(b.units));
  assert.equal(thrust[0], BOOST.punch);
  assert.equal(thrust[17], BOOST.punch);
  assert.equal(thrust[18], BOOST.thrust);
  assert.ok(BOOST.punch > BOOST.thrust);
  assert.equal(thrust[119], BOOST.thrust);
  assert.equal(thrust[120], 0, 'the burst lasts 2.0 s');
  assert.equal(thrust.filter((t) => t > 0).length, 120);
});

test('a held key does not chain bursts; a press during a burst queues one more', () => {
  const held = run(createBoost(100), () => true, 480);
  assert.equal(held.b.bursts, 1, 'holding Shift as the gas spends one pip');
  assert.ok(Math.abs(held.b.units - 75) < 1e-9);
  const queued = run(createBoost(100), (i) => i === 0 || i === 60, 300);
  assert.equal(queued.b.bursts, 2);
  assert.ok(queued.thrust.slice(0, 240).every((t) => t > 0), 'the queued burst follows on with no gap');
  assert.equal(queued.thrust[120], BOOST.thrust, 'a queued burst has no second punch');
  assert.ok(Math.abs(queued.b.units - 50) < 1e-9);
  // Only one press queues.
  const many = run(createBoost(100), (i) => i % 2 === 0 && i < 100, 400);
  assert.equal(many.b.bursts, 2);
});

test('the brake stops a burst at once, and the rest of the bottle stays in the meter', () => {
  let b = createBoost(100);
  for (let i = 0; i < 60; i++) b = stepBoost(b, i === 0 || i === 20, dt).boost;
  const r = stepBoost(b, false, dt, { stop: true });
  assert.equal(r.thrust, 0);
  assert.equal(firing(r.boost), false);
  assert.deepEqual(r.events, [{ type: 'done' }]);
  assert.ok(Math.abs(r.boost.units - 87.5) < 1e-6, 'half a bottle was used: ' + r.boost.units);
  assert.equal(stepBoost(r.boost, false, dt).thrust, 0, 'the queued one is off too');
  assert.equal(stepBoost(r.boost, true, dt).thrust, BOOST.punch, 'a new press starts a new one');
  const early = stepBoost(createBoost(100), true, dt, { stop: true });
  assert.equal(early.thrust, 0, 'no burst starts on the brake');
  assert.equal(stepBoost(early.boost, true, dt).thrust, BOOST.punch, 'pressed on the brake, it fires as the brake comes up');
  const through = stepBoost(stepBoost(createBoost(100), true, dt).boost, true, dt, { stop: true });
  assert.equal(stepBoost(through.boost, true, dt).thrust, 0, 'a button held since before the brake does not fire again');
});

test('an empty meter fires nothing; less than a pip fires nothing', () => {
  const r = stepBoost(createBoost(20), true, dt);
  assert.equal(r.thrust, 0);
  assert.equal(firing(r.boost), false);
  assert.deepEqual(r.events, [{ type: 'empty' }]);
});

test('the lateral limit is 8% lower during a burst only', () => {
  const on = stepBoost(createBoost(100), true, dt), off = stepBoost(createBoost(100), false, dt);
  assert.equal(on.lateralScale, BOOST.lateralScale);
  assert.equal(off.lateralScale, 1);
});

test('the launch: a press from 0.25 s before Go to 0.15 s after gives a pip; held over 1.0 s before Go: wheelspin', () => {
  const go = (pressAt, { touch = false, release = Infinity } = {}) => {
    let l = createLaunch();
    const events = [];
    let spinTicks = 0;
    for (let rel = -200; rel <= 60; rel++) {
      const r = stepLaunch(l, { rel, throttle: rel >= pressAt && rel < release ? 1 : 0, touch }, dt);
      l = r.launch; events.push(...r.events.map((e) => e.type));
      if (r.powerScale < 1) spinTicks++;
    }
    return { events, spinTicks };
  };
  assert.deepEqual(go(-15).events, ['bonus'], 'T+2.35 s');
  assert.deepEqual(go(-1).events, ['bonus']);
  assert.deepEqual(go(9).events, ['bonus'], 'T+2.75 s');
  assert.deepEqual(go(-16).events, [], 'too early for the pip, not long enough for wheelspin');
  assert.deepEqual(go(10).events, [], 'too late');
  assert.deepEqual(go(-10, { release: -3 }).events, [], 'let go before Go');
  const spin = go(-70);
  assert.deepEqual(spin.events, ['spin']);
  assert.equal(spin.spinTicks, Math.round(LAUNCH.spin * 60), 'power x0.5 for 0.5 s');
  assert.deepEqual(go(-70, { touch: true }).events, [], "the touch panel's automatic gas never spins");
});

test('slipstream: 0 to 25 m behind Dax and within 2 m sideways', () => {
  assert.equal(inSlipstream({ s: 100, d: 0 }, { s: 120, d: 1.5 }), true);
  assert.equal(inSlipstream({ s: 100, d: 0 }, { s: 126, d: 0 }), false);
  assert.equal(inSlipstream({ s: 100, d: 0 }, { s: 110, d: 2.5 }), false);
  assert.equal(inSlipstream({ s: 130, d: 0 }, { s: 120, d: 0 }), false, 'ahead of him');
});

test('near misses: a vehicle passed under 0.9 m at speed counts once in 4 s; a touch or a slow pass does not', () => {
  const car = { x: 0, z: 0, heading: 0, speed: 30, lateral: 0, sinceContact: 600 };
  const parked = { key: 'p1', x: 2.4, z: 1, heading: 0, hl: 2.3, hw: .95 };
  assert.ok(Math.abs(boxGap(0, 0, 0, 2.36, .95, 2.4, 1, 0, 2.3, .95) - .5) < 1e-9);
  let r = nearMisses(car, [parked], new Map(), 100);
  assert.deepEqual(r.keys, ['p1']);
  r = nearMisses(car, [parked], r.memory, 160);
  assert.deepEqual(r.keys, [], 'once in 4 s');
  assert.deepEqual(nearMisses(car, [parked], r.memory, 100 + 4 * 60).keys, ['p1']);
  assert.deepEqual(nearMisses({ ...car, speed: 12 }, [parked], new Map(), 100).keys, [], 'too slow');
  assert.deepEqual(nearMisses(car, [{ ...parked, x: 1.5 }], new Map(), 100).keys, [], 'bodies overlap: a touch');
  assert.deepEqual(nearMisses(car, [{ ...parked, x: 3.5 }], new Map(), 100).keys, [], 'more than 0.9 m');
  assert.deepEqual(nearMisses({ ...car, sinceContact: 10 }, [parked], new Map(), 100).keys, [], 'right after a contact');
  assert.deepEqual(nearMisses(car, [{ ...parked, z: -8 }], new Map(), 100).keys, [], 'still ahead of the nose');
});

test('the comeback (issue 853): a blue cell is worth more the further the player trails the leader, one more bottle at most', () => {
  assert.equal(catchUpUnits(0), 25);
  assert.equal(catchUpUnits(-50), 25); // ahead of the field
  assert.equal(catchUpUnits(CATCH_UP.from), 25);
  assert.equal(catchUpUnits(180), 40); // half way, to a step of 5
  assert.equal(catchUpUnits(CATCH_UP.full), 50);
  assert.equal(catchUpUnits(2000), 50);
  assert.equal(catchUpUnits(NaN), 25);
  let last = 0;
  for (let m = 0; m <= 1000; m += 5) { const u = catchUpUnits(m); assert.ok(u >= last && u % 5 === 0 && u <= 2 * BOOST.pip, String(m)); last = u; }
  assert.equal(cellLine(25), 'NOS +25');
  assert.equal(cellLine(40), 'NOS +40 · catch-up');
});
