import assert from 'node:assert/strict';
import test from 'node:test';
import { apart, axles, lock, outOfDrift, slip, turnRadius } from './car-turns.mjs';

const STEP = 1 / 60;
/** A note of straight.page.js: [step, speed, along, across, height, slide, turned, gas, brake, knocked, yaw, wheel, stick, drifting]. */
const note = (step, { v = 20, slide = 0, turned = 0, yaw = 0, wheel = 0, stick = 0, drifting = 0 } = {}) => [step, v, 0, 0, 0, slide, turned, 1, 0, 0, yaw, wheel, stick, drifting];

test('the radius of a turn: way by angle, counted from the full stick, and none while the run is too short', () => {
  // (20 m/s round 25 m: 0.8 radians a second, after ten steps straight on)
  const notes = Array.from({ length: 60 }, (_, k) => note(100 + k, { stick: k < 10 ? 0 : 1, turned: Math.max(0, k - 10) * .8 * STEP }));
  assert.equal(lock(notes)[0][0], 110);
  assert.ok(Math.abs(turnRadius(notes) - 25) < 1e-9);
  assert.equal(turnRadius(notes.slice(0, 40)), null);
  assert.equal(turnRadius(notes.slice(0, 5)), null);
  assert.ok(Math.abs(turnRadius(notes.map((q) => [...q.slice(0, 6), -q[6], ...q.slice(7, 12), -q[12], q[13]])) - 25) < 1e-9, 'a left turn too');
});

test('the axles: a car that turns about its front axle slides with the rear alone', () => {
  const rear = axles(Array.from({ length: 61 }, (_, k) => note(k, { yaw: 1, slide: -1.38 })));
  assert.ok(rear.front < 1e-9 && Math.abs(rear.rear - 2.76) < 1e-9, JSON.stringify(rear));
  // (steered front wheels that roll slide nowhere: the axle goes where they point)
  const wheel = .2, v = 10, yaw = v * Math.tan(wheel) / 1.38 / 2;
  const roll = axles(Array.from({ length: 61 }, (_, k) => note(k, { v, yaw, slide: yaw * 1.38, wheel })));
  assert.ok(roll.front < 1e-9 && roll.rear < 1e-9, JSON.stringify(roll));
  assert.ok(Math.abs(slip(note(0, { v: 10, slide: -10 })) - 45) < 1e-9);
});

test('out of a drift: from the stick let go to a car that goes where it points', () => {
  const notes = [];
  for (let k = 0; k < 90; k++) notes.push(note(k, k < 36 ? { stick: 1, slide: -10, drifting: 1 } : { slide: -10 * Math.max(0, 1 - (k - 36) / 30), drifting: Number(k < 50) }));
  const t = outOfDrift(notes);
  assert.ok(t > .35 && t < .5, String(t));
  assert.equal(outOfDrift(notes.slice(0, 40)), null);
  assert.equal(outOfDrift(notes.slice(0, 30)), null);
});

test('the worst difference between the turns, in percent of the first run', () => {
  assert.deepEqual(apart({ a: { x: 100, y: 50 }, b: { x: 101, y: 50 }, c: { x: 100, y: 48 } }), { percent: 4, run: 'c', turn: 'y' });
  assert.deepEqual(apart({ a: { x: 100 }, b: { x: 100 } }), { percent: 0 });
});
