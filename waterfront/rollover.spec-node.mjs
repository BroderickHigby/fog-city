// LC_ALL=C node --test waterfront/rollover.spec-node.mjs
// The player's rollover (rollover.mjs): the car goes over as one heavy body, slides to rest on the real ground, swings
// back on its wheels, and the player drives again in seconds. (owner, 2026-12-24: "The car when it rolls over isn't very realistic")
import assert from 'node:assert/strict';
import test from 'node:test';
import { createRig, startAt, flatWorld, HZ, DT, speedOf } from './physics-eval/rig.mjs';
import { createDrawn } from './physics-eval/sink.mjs';
import { startTumble } from './suspension.mjs';
import { uprightness } from './rollover.mjs';

function over({ speed, lateral = 0, axis = 'roll', rate }) {
  const rig = createRig({ car: { ...startAt(speed), lateral } }), draw = createDrawn(flatWorld);
  rig.suspension = startTumble(rig.suspension, { axis, rate });
  const out = { low: Infinity, most: 1, end: null, turned: 0, jump: 0, fastest: 0 };
  let last = null;
  for (let i = 0; i < 6 * HZ; i++) {
    const b = rig.car, s = rig.suspension;
    rig.step({ throttle: .6 });
    const d = draw(b, rig.car, s, rig.suspension), t = rig.suspension.tumble;
    out.low = Math.min(out.low, ...d.wheels, ...d.floor);
    if (last !== null) out.jump = Math.max(out.jump, Math.abs(d.up - last));
    last = d.up;
    if (t) { out.turned = t.body.turned; out.most = Math.min(out.most, uprightness(t.body.q)); if (out.end === null) out.fastest = Math.max(out.fastest, speedOf(rig.car)); }
    else out.end ??= (i + 1) * DT;
  }
  out.car = rig.car;
  return out;
}

const CRASHES = {
  'a side trip': { speed: 10, lateral: 18, rate: -6 },
  'a roll at 55 mph': { speed: 25, lateral: 5, rate: 8 },
  'a roll at 90 mph': { speed: 40, rate: 9 },
  'over the nose': { speed: 22, axis: 'pitch', rate: -4 },
  'a slow tip': { speed: 6, lateral: 6, rate: -5 },
};

test('the car goes over, never draws more than 5 cm into the road, never snaps, and drives again within 3 s', () => {
  for (const [name, crash] of Object.entries(CRASHES)) {
    const r = over(crash), start = Math.hypot(crash.speed, crash.lateral ?? 0);
    assert.ok(r.turned > Math.PI / 2, `${name}: turned ${(r.turned * 57.3).toFixed(0)} degrees`);
    assert.ok(r.low > -.05, `${name}: ${(r.low * 100).toFixed(1)} cm`);
    assert.ok(r.end !== null && r.end < 3, `${name}: back on its wheels after ${r.end?.toFixed(2)} s`);
    assert.ok(r.jump < .45, `${name}: the body turned by ${r.jump.toFixed(2)} in one tick`);
    assert.ok(r.fastest < start + 1, `${name}: a roll never speeds the car up`);
    assert.ok(r.car.speed > 8 && Math.abs(r.car.lateral) < 1.5, `${name}: drives on at ${r.car.speed.toFixed(1)} m/s`);
  }
});

test('the same crash rolls the same way each time', () => assert.deepEqual(over(CRASHES['a side trip']), over(CRASHES['a side trip'])));
