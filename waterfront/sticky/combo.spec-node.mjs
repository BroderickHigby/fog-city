// LC_ALL=C node --test waterfront/sticky/combo.spec-node.mjs
// S1, the combo: drifts, near misses, jumps (and clean stops, fare-run.mjs) raise the multiplier;
// a crash or a startled walker resets it. Read from the car state each frame.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createStyle, stepStyle, multiplier, chainAfter, STYLE } from './combo.mjs';

const base = { x: 0, z: 0, heading: 0, speed: 14, lateral: 0, grounded: true, hits: 0, personBumps: 0, impactSpeed: 0 };
function run(frames, bodies = () => []) {
  let s = createStyle(); const out = [];
  frames.forEach((car, i) => { const r = stepStyle(s, car, 1 / 60, bodies(i, car)); s = r.style; out.push(...r.events); });
  return out.map((e) => e.type);
}
const hold = (n, car) => Array.from({ length: n }, () => ({ ...base, ...car }));

test('multiplier steps: x1, x2 from 2 moves, x3 from 5, x4 from 9', () => {
  assert.deepEqual([0, 1, 2, 4, 5, 8, 9, 20].map(multiplier), [1, 1, 2, 2, 3, 3, 4, 4]);
  assert.equal(chainAfter(3, [{ type: 'drift' }, { type: 'jump' }]), 5);
  assert.equal(chainAfter(7, [{ type: 'drift' }, { type: 'crash' }, { type: 'near' }]), 1);
  assert.equal(chainAfter(7, [{ type: 'scare' }]), 0);
});

test('a drift counts when it is held and released, a brief slide does not', () => {
  assert.deepEqual(run([...hold(10, {}), ...hold(50, { lateral: 4 }), ...hold(5, {})]), ['drift']);
  assert.deepEqual(run([...hold(10, {}), ...hold(20, { lateral: 4 }), ...hold(5, {})]), []);
  assert.deepEqual(run([...hold(60, { lateral: 4, speed: 4 }), ...hold(5, {})]), []);
});

test('a jump counts after 0.35 s in the air; a hop does not', () => {
  assert.deepEqual(run([...hold(5, {}), ...hold(30, { grounded: false }), ...hold(3, {})]), ['jump']);
  assert.deepEqual(run([...hold(5, {}), ...hold(12, { grounded: false }), ...hold(3, {})]), []);
});

test('a crash and a startled walker are told apart; a soft touch is neither', () => {
  assert.deepEqual(run([...hold(5, {}), ...hold(2, { hits: 1, impactSpeed: 6 })]), ['crash']);
  assert.deepEqual(run([...hold(5, {}), ...hold(2, { hits: 1, impactSpeed: 1 })]), []);
  assert.deepEqual(run([...hold(5, {}), ...hold(2, { personBumps: 1, hits: 1, impactSpeed: 2 })]), ['scare']);
});

test('a near miss: a car passed with under 1 m, at speed, once per car; a hit nearby is not one', () => {
  // the taxi at 16 m/s heading north passes a parked car 0.6 m to its right
  const frames = Array.from({ length: 90 }, (_, i) => ({ ...base, speed: 16, z: 20 - i * 16 / 60 }));
  const parked = () => [{ key: 'p1', x: .95 + .6 + .95, z: 0, heading: 0, vx: 0, vz: 0, hl: 2.3, hw: .95 }];
  assert.deepEqual(run(frames, parked), ['near']);
  const far = () => [{ key: 'p2', x: 5, z: 0, heading: 0, vx: 0, vz: 0, hl: 2.3, hw: .95 }];
  assert.deepEqual(run(frames, far), []);
  const slow = frames.map((c) => ({ ...c, speed: 6 }));
  assert.deepEqual(run(slow, parked), []);
  assert.ok(STYLE.clearance <= 1);
});
