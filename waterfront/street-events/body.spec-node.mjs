// Things fixed to a car of the traffic sit where three.js draws the car (body.mjs against vehicle-ground.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import { CAR } from '../../src/sim/car.ts';
import { FLEET_DRAW_LIFT_M, placeVehicle } from '../vehicle-ground.mjs';
import { LIFT, about, gap, inFront, mount, times, turnOf, turned } from './body.mjs';

const near = (a, b, what, most = 1e-9) => a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) < most, `${what}: ${a} against ${b}`));
/** The same turn has two quaternions, q and -q. */
const same = (a, b, what) => near(a.map((v) => v * Math.sign(a[3] * b[3] + a[0] * b[0] + a[1] * b[1] + a[2] * b[2])), b, what);
const POSES = [[0, 0, 0], [1.1, 0.2, 0], [-2.4, 0, 0.15], [3, -0.25, -0.2], [5.6, 0.3, 0.12], [-0.4, -0.1, 0.3]].map(([heading, pitch, roll], i) => ({ x: 100 - 40 * i, y: 3 + i, z: -50 + 17 * i, heading, pitch, roll }));

test('a thing fixed to a car is where the car is drawn, on the level, on a hill and in a bend', () => {
  assert.equal(LIFT, FLEET_DRAW_LIFT_M);
  const chassis = new T.Group(), thing = new T.Object3D();
  chassis.add(thing);
  for (const c of POSES) for (const [right, up, back] of [[0, 0, 0], [1.2, 1.8, -2], [-0.9, 0.4, 3.1]]) {
    const q = times(about('y', 0.7), about('x', -0.3));
    placeVehicle(chassis, null, c, null, null, LIFT);
    thing.position.set(right, up, back); thing.quaternion.fromArray(q);
    chassis.updateMatrixWorld(true);
    const m = mount(c, [right, up, back], q);
    near([m.x, m.y, m.z], thing.getWorldPosition(new T.Vector3()).toArray(), 'place');
    same(m.q, thing.getWorldQuaternion(new T.Quaternion()).toArray(), 'turn');
    same(mount(c, [right, up, back]).q, chassis.quaternion.toArray(), 'turn of the car');
  }
});

test('turns: into a given array, one after another, and of a vector, as three.js does them', () => {
  const out = [9, 9, 9, 9];
  for (const c of POSES) {
    assert.equal(turnOf(c, out), out);
    const q = new T.Quaternion().setFromEuler(new T.Euler(c.pitch, -c.heading, -c.roll, 'YXZ'));
    same(out, q.toArray(), 'turnOf');
    near(turned(out, 1, 2, 3), new T.Vector3(1, 2, 3).applyQuaternion(q).toArray(), 'turned');
  }
  for (const [axis, v] of [['x', [1, 0, 0]], ['y', [0, 1, 0]], ['z', [0, 0, 1]]]) same(about(axis, 0.8), new T.Quaternion().setFromAxisAngle(new T.Vector3(...v), 0.8).toArray(), axis);
});

test('the gap to the car: nothing inside its body, metres outside it, whatever way it points', () => {
  for (const heading of [0, 0.7, 2, -1.3]) {
    const car = { x: 10, z: -4, heading }, s = Math.sin(heading), c = Math.cos(heading), at = (along, across) => [10 + s * along + c * across, -4 - c * along + s * across];
    assert.equal(gap(car, ...at(CAR.halfLength - 0.1, CAR.halfWidth - 0.1)), 0);
    assert.ok(Math.abs(gap(car, ...at(CAR.halfLength + 3, 0)) - 3) < 1e-9);
    assert.ok(Math.abs(gap(car, ...at(0, -CAR.halfWidth - 2)) - 2) < 1e-9);
    assert.ok(Math.abs(gap(car, ...at(-CAR.halfLength - 3, CAR.halfWidth + 4)) - 5) < 1e-9);
    const f = inFront(car, ...at(7, -2));
    assert.ok(Math.abs(f.along - 7) < 1e-9 && Math.abs(f.across + 2) < 1e-9);
  }
});
