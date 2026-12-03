// The crash (owner, 2026-11-30): a small hit stays as it was; a big hit or a tip with the turn to go
// over rolls the car with its weight, it slides and comes to rest, and on its side or roof it is put
// back after 2 s (R at once). LC_ALL=C node --test waterfront/suspension-tumble.spec-node.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeCar } from '../src/sim/car.ts';
import { buildWorld } from '../src/sim/world.ts';
import { DT } from '../src/sim/contract.ts';
import { restingSuspension, wheelSupports, stepCurb, hitTumble, startTumble, tumbleHeight, TUMBLE, RIGHTING } from './suspension.mjs';
import { carLimits, stepCarBody } from './race/car-step.mjs';
import { collisionJolt } from './contact-effects/jolt.mjs';
import { RACE_TUNES } from './race/tune.mjs';
import { crashReset, resetIn } from './race/crash-view.js';

const ROAD = { grip: 1, drag: 0, dragRight: 0, dragRear: 0, soft: 0, wheels: ['pavement', 'pavement', 'pavement', 'pavement'] };
const wall = buildWorld([{ tileId: 'wall', buildings: [{ id: 'wall', footprint: [[0, -900], [2, -900], [2, 300], [0, 300]], baseY: 0, topY: 8 }], ground: null }]);
const flat = buildWorld([{ tileId: 'flat', buildings: [], ground: null }]);
const IDLE = { throttle: 0, steer: 0, brake: 0, actions: 0 };

/** A car into the wall at x = 0: `deg` off north toward it at `v` m/s (90: a broadside slide at `v`). Steps `seconds`. */
function intoWall(v, deg, { tune = RACE_TUNES.taxi, seconds = 8, input = IDLE } = {}) {
  const h = deg * Math.PI / 180;
  let car = deg === 90 ? { ...makeCar(-4, 0, 0), lateral: v } : { ...makeCar(-7, 0, h), speed: v };
  let s = restingSuspension(wheelSupports(car, () => 0));
  const trace = [];
  for (let i = 0; i < seconds * 60; i++) {
    const before = car, contacts = [];
    const n = stepCarBody({ world: wall, car, input: s.tumble ? input : IDLE, obstacles: [], contacts, suspension: s, limits: carLimits(car, s, ROAD.wheels, 0, { manual: true, tune }), roadFeel: ROAD, tireHeight: () => 0, dt: DT });
    s = collisionJolt(n.suspension, before, n.advanced, contacts, DT); car = n.car;
    trace.push({ t: i * DT, tumble: s.tumble, car, s });
    if (crashReset(s)) break;
  }
  return trace;
}

test('the flip threshold: a small hit stays as it was; a big one across the car rolls it', () => {
  assert.equal(hitTumble(TUMBLE.bigHit - .5, 0, -12), null, 'under the closing speed');
  assert.equal(hitTumble(20, -19, -2), null, 'a frontal stop at 20 m/s rocks the nose, it never flips');
  const t = hitTumble(16, 0, 14);
  assert.equal(t.axis, 'roll');
  assert.ok(t.rate < 0, 'pushed to the right: the top goes right, the left side lifts (roll is right side up)');
  assert.ok(hitTumble(16, 0, -14).rate > 0);
  // In the wall world: a 20 m/s glance at 10 degrees and a 20 m/s nose-in at 60 degrees stay small hits.
  for (const [v, deg] of [[20, 10], [20, 60]]) {
    const tr = intoWall(v, deg, { seconds: 3 });
    assert.ok(tr.some((p) => p.car.hits > 0), 'it hit');
    assert.ok(tr.every((p) => !p.tumble), `${v} m/s at ${deg} degrees: no tumble`);
  }
});

test('a broadside into a wall at 25 m/s: the body rolls with its weight, slaps, slides, rests, and is put back after 2 s', () => {
  const tr = intoWall(25, 90);
  const start = tr.findIndex((p) => p.tumble);
  assert.ok(start >= 0, 'it tumbles');
  const end = tr.at(-1);
  assert.ok(crashReset(end.s), 'a reset is due');
  assert.ok(end.s.tumble.flipped && end.s.tumble.settled, 'on its side or roof, at rest');
  assert.ok(end.s.tumble.still >= TUMBLE.resetAfter - 1e-9 && end.s.tumble.still < TUMBLE.resetAfter + DT + 1e-9, 'exactly 2 s at rest');
  const restAt = tr.findIndex((p) => p.tumble?.settled && p.tumble.still > 0);
  assert.ok(tr.slice(start, restAt).every((p) => !crashReset(p.s)), 'no reset while it still rolls or slides');
  // Weight: the body is never under the road; it turns past 90 degrees; the slide slows and stops.
  for (const p of tr.slice(start)) assert.ok(p.s.offset > -1e-6 || Math.abs(p.s.roll) < .3, 'the body stays on the road');
  assert.ok(tr.slice(start).some((p) => Math.abs(p.tumble.angle) > Math.PI / 2), 'over onto its side');
  assert.ok(Math.hypot(end.car.speed, end.car.lateral) < TUMBLE.stillSpeed);
  // The banner counts down 2 s from rest.
  const banner = tr.slice(restAt).map((p) => resetIn(p.s));
  assert.ok(banner[0] > 1.9 && banner.at(-1) < .05 && banner.every((b, i) => i === 0 || b <= banner[i - 1] + 1e-9));
});

test('nobody drives a tumbling car: full gas and steer once it tumbles change nothing', () => {
  const a = intoWall(25, 90, { seconds: 3 }), b = intoWall(25, 90, { seconds: 3, input: { throttle: 1, steer: 1, brake: 0, actions: 0 } });
  const i = a.findIndex((p) => p.tumble);
  assert.equal(b.findIndex((p) => p.tumble), i);
  const j = Math.min(a.length, b.length) - 1;
  assert.ok(Math.abs(a[j].car.x - b[j].car.x) < 1e-9 && Math.abs(a[j].car.z - b[j].car.z) < 1e-9, 'same path');
});

test('a full roll that lands on its wheels drives on: no reset', () => {
  let car = { ...makeCar(0, 0, 0), speed: 15 };
  let s = startTumble(restingSuspension(wheelSupports(car, () => 0)), { axis: 'roll', angle: 0, rate: -12 });
  let most = 0, t = 0;
  for (; t < 8 * 60 && s.tumble; t++) {
    ({ car, suspension: s } = stepCurb(car, s, () => 0, DT, car));
    if (s.tumble) most = Math.max(most, Math.abs(s.tumble.angle));
    assert.ok(!crashReset(s));
  }
  assert.ok(!s.tumble, 'back to the springs');
  assert.ok(most > 1.5 * Math.PI, 'it went all the way round: ' + most.toFixed(2));
  assert.equal(s.roll, 0);
});

test('a tip with the speed and the turn to go over is a crash; a slow tip still rights itself', () => {
  const car = { ...makeCar(0, 0, 0), speed: 20 };
  let s = { ...restingSuspension(), roll: .62, rollRate: 6, spring: [0, 0, .62], atRest: false };
  ({ suspension: s } = stepCurb(car, s, () => 0, DT, car));
  assert.ok(s.tumble, 'going over at speed');
  let r = { ...restingSuspension(), roll: .9, rollRate: .5, spring: [0, 0, .9], atRest: false };
  ({ suspension: r } = stepCurb(car, r, () => 0, DT, car));
  assert.ok(!r.tumble && r.tip, 'no turn to go over: the old righting');
  const still = makeCar(0, 0, 0);
  let q = { ...restingSuspension(), roll: .62, rollRate: 6, spring: [0, 0, .62], atRest: false };
  ({ suspension: q } = stepCurb(still, q, () => 0, DT, still));
  assert.ok(!q.tumble, 'at a standstill a tip rights itself as before (RIGHTING.from ' + RIGHTING.from + ')');
});

test('the body box: its centre sits on the road on every face, highest over an edge', () => {
  assert.ok(Math.abs(tumbleHeight('roll', 0) - TUMBLE.below) < 1e-12);
  assert.ok(Math.abs(tumbleHeight('roll', Math.PI / 2) - TUMBLE.halfWidth) < 1e-12);
  assert.ok(Math.abs(tumbleHeight('roll', Math.PI) - TUMBLE.above) < 1e-12);
  assert.ok(tumbleHeight('roll', Math.atan2(TUMBLE.halfWidth, TUMBLE.below)) > TUMBLE.halfWidth);
});

test('without a big hit the flat-road step is the springs as before (no tumble field)', () => {
  let car = { ...makeCar(0, 0, 0), speed: 30 }, s = restingSuspension(wheelSupports(car, () => 0));
  for (let i = 0; i < 120; i++) {
    const n = stepCarBody({ world: flat, car, input: { throttle: 0, steer: i < 60 ? 1 : -1, brake: i > 90 ? 1 : 0, actions: 0 }, suspension: s, limits: carLimits(car, s, ROAD.wheels, 0, { manual: true, tune: RACE_TUNES.taxi }), roadFeel: ROAD, tireHeight: () => 0, dt: DT });
    car = n.car; s = n.suspension;
    assert.ok(!s.tumble);
  }
});
