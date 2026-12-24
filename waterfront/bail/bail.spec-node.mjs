// Out of a moving car: the choice, the way out, the tumble, getting up and the empty car, without a browser.
import assert from 'node:assert/strict';
import test from 'node:test';
import { BODY, J, len, sub } from '../skateboard/points.mjs';
import { gapTo } from '../skateboard/ride.mjs';
import { BAIL, ROLL, beside, createDive, emptyInput, exitKind, pose, rollOn, velocityOf, wayOut } from './bail.mjs';

const DT = 1 / 60;
const car = (speed, o = {}) => ({ x: 0, y: 0, z: 0, heading: 0, speed, lateral: 0, vy: 0, grounded: true, ...o });
const box = (c, o = {}) => ({ key: 'taxi', x: c.x, z: c.z, y: 0, top: 1.5, box: { heading: c.heading, hl: 2.3, hw: 0.95 }, ...o });
const street = (things = [], o = {}) => ({ height: () => 0, wall: () => false, things: (p) => things.filter((t) => Math.hypot(t.x - p.x, t.z - p.z) < 12), ...o });
function play(dive, each = () => {}) { let n = 0; for (; dive.phase !== 'done' && n < 900; n++) { dive.step(DT); each(dive); } return n * DT; }

test('a standing car is left by its door, a slow one by a step out, a fast or flying one by a dive', () => {
  assert.deepEqual([0, 0.4, 2, 4.5, 5, 40].map((v) => exitKind(v)), ['door', 'door', 'step', 'step', 'dive', 'dive']);
  assert.equal(exitKind(0, false), 'dive');
});
test('the driver goes out of the own door, or the far one, or over the roof', () => {
  assert.equal(wayOut(car(20), 0.95, () => true).side, -1);
  assert.equal(wayOut(car(20), 0.95, (p) => p.x > 0).side, 1);
  assert.equal(wayOut(car(20), 0.95, () => false).side, 0);
  // (north is -z: the left of a car that faces north is west)
  assert.ok(beside(car(0), -1).x < 0 && beside(car(0), 0, 1).z < 0);
});
test('a dive at any speed carries on with the car, comes to rest and ends on the feet', () => {
  let short = 0;
  for (const speed of [5, 10, 20, 32, 60]) {
    const c = car(speed), v = velocityOf(c), dive = createDive(c, street([box(c)]));
    let stretch = 0;
    const bone = () => Math.abs(len(sub(dive.fall.p[J.hipL], dive.fall.p[J.knL])) - BODY.thigh);
    const took = play(dive, () => { stretch = Math.max(stretch, bone()); for (const q of dive.joints()) assert.ok(q.every(Number.isFinite) && q[1] > -0.05 && q[1] < 6, 'near the ground'); });
    const at = dive.at();
    assert.ok(took > 1.5 && took < BAIL.tumble + BAIL.rise + 0.1, speed + ' m/s takes ' + took);
    assert.ok(at.z < short + (speed > BAIL.most ? 3 : 0), 'farther than the slower one: ' + at.z);
    short = at.z;
    assert.ok(Math.abs(at.y) < 1e-6 && at.speed === 0 && v.z < 0);
    assert.ok(stretch < 0.09, speed + ' m/s: a thigh stretches ' + stretch);
  }
});
test('on the feet within four seconds at any speed, on the level and down a steep block', () => {
  for (const mph of [15, 30, 60, 90, 120]) for (const grade of [0, 0.2, 0.3]) {
    const c = car(mph / 2.237), dive = createDive(c, street([], { height: (x, z) => grade * z })), took = play(dive);
    assert.ok(took <= 4, mph + ' mph, grade ' + grade + ': ' + took.toFixed(2) + ' s');
    assert.ok(Math.abs(dive.at().y - grade * dive.at().z) < 0.01, 'on the street');
  }
});
test('a dive off a high place ends on the ground below, not in the air', () => {
  const dive = createDive(car(20, { y: 30, grounded: false }), street());
  play(dive);
  assert.equal(dive.at().y, 0);
  assert.ok(dive.fall.p[J.hipL][1] < 1.2);
});
test('the driver clears the own car, and never touches a person', () => {
  const person = { key: 'p', x: -1.6, z: -9, r: 0.35, y: undefined, top: 1.8, person: true, quiet: true };
  const moving = car(12), things = [box(moving), person], dive = createDive(moving, street(things));
  play(dive, (d) => {
    things[0].z -= 12 * DT;
    for (const q of d.joints()) assert.ok(gapTo(person, q[0], q[2]) > 0.2, 'clear of the person');
  });
  assert.ok(dive.at().x < -0.95, 'out on the left');
});
test('getting up is on a clear spot', () => {
  const c = car(8), first = createDive(c, street());
  play(first);
  const there = first.at(), wall = { key: 'w', x: there.x, z: there.z, r: 0.5, y: 0, top: 0.4 }, again = createDive(c, street([wall]));
  play(again);
  assert.ok(gapTo(wall, again.at().x, again.at().z) > 0.4);
});
test('sitting and standing keep the measures of the body', () => {
  for (const how of ['seat', 'stand']) {
    const P = pose({ x: 1, y: 2, z: 3, heading: 0.7 }, how), d = (a, b) => len(sub(P[J[a]], P[J[b]]));
    for (const [a, b, want] of [['shL', 'elL', BODY.upperArm], ['elR', 'haR', BODY.foreArm], ['hipL', 'knL', BODY.thigh], ['knR', 'anR', BODY.calf], ['shL', 'shR', BODY.shoulder * 2]]) assert.ok(Math.abs(d(a, b) - want) < 0.02, how + ' ' + a);
    assert.ok(P[J.crown][1] > P[J.hipL][1]);
  }
});
test('the empty car coasts, then slows, and is parked at rest, never on its roof', () => {
  assert.equal(emptyInput(1).brake, 0);
  assert.ok(emptyInput(6).brake > emptyInput(3).brake && emptyInput(99).brake === ROLL.brake);
  const run = (speed, upright, away = 5) => { const e = { t: 0, still: 0 }; let n = 0; while (!rollOn(e, car(speed), upright, away, DT)) n++; return n * DT; };
  assert.ok(run(0.1, true) < 0.5);
  assert.ok(run(0.1, false) > 20 && run(10, true) > 20);
  assert.equal(run(10, true, ROLL.far + 1), 0);
});
