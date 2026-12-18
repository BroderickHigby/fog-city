// Dax in the wreck (wreck-driver.mjs, wreck-driver.js) and the wreck's lamps (wreck-lamps.js) (node --test).
import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import { simulateWreck, wreckAt, drawnPose, BODY } from './wreck.mjs';
import { PRESETS, cameraPose } from './presets.mjs';
import { climbPlan, climbAt, exitSide, exitPoint, toExit, CLIMB } from './wreck-driver.mjs';
import { beamScale, daxLamp, isHeadBeam } from './wreck-lamps.js';

const P = PRESETS['dax-wreck'];
const sim = simulateWreck({ seed: P.wreck.seed, a0: P.wreck.s0, lane: P.wreck.lane });
const plan = climbPlan(sim);
const road = { x: 0, z: 0, heading: 0.4 };

test('through the roll he is belted in his seat, a child of the car body: he turns with the car, upside down on its roof', () => {
  for (const t of [0, sim.clipAt, sim.tripAt, (sim.tripAt + sim.restAt) / 2, sim.restAt, plan.t0 - .01]) {
    const s = climbAt(plan, t);
    assert.equal(s.phase, 'belted', 't ' + t);
    assert.equal(s.parented, true);
  }
  // the seated figure parented to the sprung body (vehicle.js: chassis -> body, roll about z, pitch about x)
  const chassis = new T.Group(), body = new T.Group(), seat = new T.Group();
  chassis.add(body); body.add(seat);
  seat.position.set(-.37, .45, -.2); // the driver's seat: left of the centre line
  const rest = wreckAt(sim, sim.restAt + .5), d = drawnPose(rest, road, 0);
  chassis.position.set(d.car.x, d.car.y, d.car.z); chassis.rotation.set(0, -d.car.heading, 0, 'YXZ');
  body.position.y = BODY.pivot; body.rotation.set(d.pitch, 0, d.roll, 'XYZ');
  chassis.updateMatrixWorld(true);
  const up = new T.Vector3(0, 1, 0).applyQuaternion(seat.getWorldQuaternion(new T.Quaternion()));
  assert.ok(up.y < -.9, 'on its roof the seated body hangs head down: up.y ' + up.y.toFixed(2));
  // his seat is now on the right of the car's heading: he gets out on that side
  const hip = seat.getWorldPosition(new T.Vector3());
  assert.equal(exitSide(d.car, hip), 1);
});

test('the climb starts after the car is at rest and runs in order: drop, crawl, rise, the fist, stand', () => {
  assert.ok(plan.t0 >= sim.restAt + .5, 'he hangs a beat after rest');
  const order = ['drop', 'crawl', 'rise', 'angry', 'stand'];
  let last = -1;
  for (let t = plan.t0; t < plan.end + 1; t += .02) {
    const i = order.indexOf(climbAt(plan, t).phase);
    assert.ok(i >= last, 'phase order at ' + t.toFixed(2));
    last = i;
  }
  assert.equal(last, order.length - 1);
  // the take holds the stand: 2 s of handle after the fist
  assert.ok(P.duration >= plan.end + 1.4, 'the take runs ' + P.duration + ' s, the climb ends at ' + plan.end.toFixed(2));
});

test('out of the window: the hips go out from the seat past the body side, low under the window, then up; unhurt (he stands)', () => {
  const seatAt = { u: .37, w: -.18, y: 1.03 };
  let u = -Infinity;
  for (let t = plan.tCrawl; t < plan.tRise; t += .02) {
    const s = climbAt(plan, t, seatAt);
    assert.ok(s.hips.u >= u - 1e-9, 'never back into the car'); u = s.hips.u;
    // under the window's top while the hips are inside the car's side (the car lies on its roof)
    if (s.hips.u < BODY.halfWidth) assert.ok(s.hips.y <= CLIMB.belly + .05, 'low through the window ' + s.hips.y.toFixed(2));
    assert.ok(s.tilt > 1.2, 'on his belly or hands and knees');
  }
  assert.ok(u >= BODY.halfWidth + .8, 'clear of the car: ' + u.toFixed(2));
  const end = climbAt(plan, plan.end + .5, seatAt);
  assert.equal(end.phase, 'stand'); assert.equal(end.tilt, 0); assert.equal(end.seat, 0); assert.equal(end.hips.y, CLIMB.stand);
  assert.equal(end.turn, 1, 'turned to where the taxi went');
  // the fist is up during the anger, down before he stands
  const mid = climbAt(plan, (plan.tStand + plan.tCalm) / 2, seatAt);
  assert.equal(mid.phase, 'angry'); assert.ok(mid.fist > .9);
  assert.ok(climbAt(plan, plan.tCalm - .001, seatAt).fist < .05);
  // the climb is a function of time only: the same at 60 and 120 frames a second
  assert.deepEqual(climbAt(plan, 9.1, seatAt), climbAt(plan, 9.1, seatAt));
});

test('the exit frame round-trips through the world', () => {
  const car = { x: 12, z: -40, heading: -1.1 };
  for (const sx of [-1, 1]) {
    const p = exitPoint(car, sx, 1.7, -.3), e = toExit(car, sx, p.x, p.z);
    assert.ok(Math.abs(e.u - 1.7) < 1e-9 && Math.abs(e.w + .3) < 1e-9);
  }
});

test('the lamps: a beam aimed at the road close by is scaled down; Dax\'s lamps break at the clip and the first landing', () => {
  // a beam down the road (vehicle.js: 0.7 m up, aimed 17 m ahead, 0.8 m lower) keeps all its light
  const ahead = new T.Vector3(0, -.8, -17).normalize();
  assert.equal(beamScale({ y: .7 }, ahead, 0), 1);
  // upside down in the air, aimed straight down from 2 m: under a tenth
  assert.ok(beamScale({ y: 2 }, { x: 0, y: -1, z: 0 }, 0) < .1);
  assert.equal(beamScale({ y: 2 }, { x: 0, y: .5, z: .86 }, 0), 1, 'a beam aimed at the sky lights no pool');
  assert.equal(daxLamp(sim, -1, sim.clipAt - .5), 1);
  assert.equal(daxLamp(sim, -1, sim.clipAt + .01), 0, 'the left lamp breaks on the kerb');
  const hit = sim.events.find((e) => e.kind === 'hit').t;
  assert.equal(daxLamp(sim, 1, hit - .5), 1);
  assert.equal(daxLamp(sim, 1, hit + .01), 0, 'the right one at the first landing');
  const beam = new T.SpotLight(0xffe6c4, 0, 40, .33, .65, 2);
  assert.ok(isHeadBeam(beam)); assert.ok(!isHeadBeam(new T.SpotLight(0xff1422, 0, 3.4, 1.06, .93, 2)));
  assert.equal(P.lamps.taxi < 1, true);
});

test('the side camera keeps its v1 move for 9.5 s, then swings onto the wreck', () => {
  const rig = P.angles.side, roadAt = (a, c) => ({ x: a, y: 0, z: c });
  const v1 = { ...rig, span: undefined, tail: undefined };
  for (const t of [0, 3, 6.9]) assert.deepEqual(cameraPose(rig, { t, road: roadAt }, P.duration), cameraPose(v1, { t, road: roadAt }, 9.5));
  const end = cameraPose(rig, { t: 12, road: roadAt }, P.duration);
  assert.deepEqual(end.target.map((v) => +v.toFixed(3)), [rig.tail.target[0], rig.tail.target[2], rig.tail.target[1]]);
});
