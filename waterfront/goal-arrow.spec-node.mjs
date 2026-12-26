// LC_ALL=C node --test waterfront/goal-arrow.spec-node.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { goalDirection, mapArrow, viewHeading } from './goal-arrow.mjs';

const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, a + ' is not ' + b);

test('the arrow points straight at the goal, whatever the streets do', () => {
  // (north is -z, east is +x)
  near(goalDirection({ x: 0, z: -100 }, { x: 0, z: 0, heading: 0 }).bearing, 0);
  near(goalDirection({ x: 100, z: 0 }, { x: 0, z: 0, heading: 0 }).bearing, Math.PI / 2);
  near(goalDirection({ x: 100, z: 0 }, { x: 0, z: 0, heading: Math.PI / 2 }).bearing, 0);
  near(goalDirection({ x: -100, z: 0 }, { x: 0, z: 0, heading: 0 }).bearing, -Math.PI / 2);
  near(goalDirection({ x: 30, z: -40 }, { x: 0, z: 0, heading: 2 }).metres, 50);
});
test('it is relative to where the player looks', () => {
  near(goalDirection({ x: 0, z: -100 }, { x: 0, z: 0, heading: 1 }, .25).bearing, -.25);
});
test('a camera that looks north, east and south', () => {
  // (columns of a world matrix: the third one is backward)
  const looking = (x, z) => { const e = Array(16).fill(0); e[8] = -x; e[10] = -z; return e; };
  near(viewHeading(looking(0, -1)), 0);
  near(viewHeading(looking(1, 0)), Math.PI / 2);
  near(Math.abs(viewHeading(looking(0, 1))), Math.PI);
});
test('the map card shows the same direction', () => {
  assert.deepEqual([0, .7, 1.6, -1.6, 3.1, -3.1].map(mapArrow), ['↑', '↗', '→', '←', '↓', '↓']);
});
