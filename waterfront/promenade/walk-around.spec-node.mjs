import test from 'node:test';
import assert from 'node:assert/strict';
import { wayAround, clearance, ROOM } from './walk-around.mjs';

const car = { x: 0, z: 0, heading: 0, hl: 2.2, hw: .9 };
const walk = (from, way) => {
  const out = [];
  for (const to of way) { for (let i = 0; i <= 40; i++) out.push({ x: from.x + (to.x - from.x) * i / 40, z: from.z + (to.z - from.z) * i / 40 }); from = to; }
  return out;
};

test('the way goes around the nearer end of a car, and straight when nothing stands there', () => {
  const from = { x: 2, z: 1 }, to = { x: -2, z: 1 };
  assert.deepEqual(wayAround(from, to, []), [to]);
  const way = wayAround(from, to, [car]);
  assert.deepEqual(way.at(-1), to);
  for (const p of walk(from, way)) { assert.ok(clearance(car, p) > ROOM - .01); assert.ok(p.z > .99); }
});

test('a post at the nearer end sends the rider around the other one', () => {
  const from = { x: 2, z: 1 }, to = { x: -2, z: 1 }, post = (x, z) => Math.hypot(x, z - 2.7) < .5;
  const way = wayAround(from, to, [car], post);
  for (const p of walk(from, way)) assert.ok(!post(p.x, p.z));
  assert.ok(way.some((p) => p.z < -2.2));
});

test('with no way around, the rider still arrives', () => {
  const to = { x: -2, z: 1 };
  assert.deepEqual(wayAround({ x: 2, z: 1 }, to, [car], () => true), [to]);
});

test('a rider who starts or ends off the corner of a car goes around it too', () => {
  const a = { x: 1.1, z: 2.4 }, b = { x: -2, z: 1 };
  for (const [from, to] of [[a, b], [b, a]]) for (const p of walk(from, wayAround(from, to, [car]))) assert.ok(clearance(car, p) > .15);
});
