// LC_ALL=C node --test waterfront/sticky/ride-stall.spec-node.mjs
// S6: a ride along held in a fare with nothing holding it (the Mission St stall) is put back on its lane
// further along; a light, a crossing, the curb, the passenger's door or a real queue are waited out.
import assert from 'node:assert/strict';
import test from 'node:test';
import { STALL, createStall, stepStall } from './ride-stall.mjs';

// (the traced stall: the taxi stands on Mission St, held "traffic", no drawn car near, the drop-off 494 m on)
const stuck = { mode: 'tour', target: { x: -336.8, z: 479.9 }, car: { x: 78.9, z: 213.8, heading: -2.16, speed: 0, lateral: 0 }, walking: null, waiting: 'traffic', rider: 'boarded', paused: false, vehicles: [] };
function run(s, seconds, dt = 1 / 30) {
  let st = createStall(); const nudges = [];
  for (let t = 0; t < seconds; t += dt) { const r = stepStall(st, s, dt); st = r.stall; if (r.nudge !== null) nudges.push(+t.toFixed(1) + ':' + r.nudge); }
  return nudges;
}

test('the traced stall is nudged along within 8 s, further each time it holds again', () => {
  const n = run(stuck, 30);
  assert.equal(n.length, 3, n.join(' '));
  assert.ok(Number(n[0].split(':')[0]) <= STALL.seconds + .1);
  assert.deepEqual(n.map((x) => Number(x.split(':')[1])), [12, 25, 45]);
});

test('lights, stop signs, crossings, the curb, the door and a real queue are waited out', () => {
  for (const waiting of ['signal', 'stop', 'crosswalk']) assert.deepEqual(run({ ...stuck, waiting }, 60), [], waiting);
  for (const rider of ['approaching', 'boarding', 'exiting', 'alighting']) assert.deepEqual(run({ ...stuck, rider }, 60), [], rider);
  assert.deepEqual(run({ ...stuck, target: { x: 80, z: 220 } }, 60), [], 'at the curb');
  // (a drawn car 10 m ahead of the taxi's nose: heading -2.16 is toward -x, +z)
  const ahead = { x: 78.9 + Math.sin(-2.16) * 10, z: 213.8 - Math.cos(-2.16) * 10, active: true };
  assert.deepEqual(run({ ...stuck, vehicles: [ahead] }, 60), [], 'queue');
  // (an undrawn record there does not hold it)
  assert.equal(run({ ...stuck, vehicles: [{ ...ahead, active: false }] }, 20).length, 2);
});

test('only a ride along with a passenger target, moving or paused, never', () => {
  assert.deepEqual(run({ ...stuck, mode: 'driver' }, 30), []);
  assert.deepEqual(run({ ...stuck, target: null }, 30), []);
  assert.deepEqual(run({ ...stuck, paused: true }, 30), []);
  assert.deepEqual(run({ ...stuck, car: { ...stuck.car, speed: 4 } }, 30), []);
});
