import test from 'node:test';
import assert from 'node:assert/strict';
import { buildWorld } from '../../src/sim/world.ts';
import { cityReturn, RUN_M } from './city-return.mjs';

const street = (name, points, more = {}) => ({ name, kind: 'residential', widthM: 8, lanes: 2, points, ...more });

test('back to the city: a straight run long enough to drive away on, not the nearest short piece before a bend', () => {
  // a bend right by the start (two 20 m pieces), and a long straight 60 m away
  const bend = street('Bend Rd', [[0, 0], [20, 0], [34, -14]]), straight = street('Long Rd', [[60, 0], [60, -120]]);
  const pose = cityReturn({ x: 5, z: 5 }, { edges: [bend, straight] }, buildWorld([]), () => 3);
  assert.ok(pose, 'a place is found');
  assert.ok(Math.abs(pose.x - 60) < 2, `on the long street (x ${pose.x})`);
  assert.equal(pose.y, 3);
  // facing along it, so the run ahead is the street's own line
  const dx = Math.sin(pose.heading), dz = -Math.cos(pose.heading);
  assert.ok(Math.abs(dx) < 1e-6 && Math.abs(Math.abs(dz) - 1) < 1e-6);
});

test('back to the city: a run with something standing in it is passed over', () => {
  const a = street('Near St', [[0, 0], [0, -100]], { oneway: true }), b = street('Far St', [[50, 0], [50, -100]], { oneway: true });
  const tree = { x: 1.6, z: -20, r: .8 }; // in the lane of Near St, inside the first RUN_M
  assert.ok(20 < RUN_M);
  const pose = cityReturn({ x: 0, z: 0 }, { edges: [a, b] }, buildWorld([]), () => 0, ({ x, z }) => (Math.hypot(x - tree.x, z - tree.z) < 4 ? [tree] : []));
  assert.ok(pose && Math.abs(pose.x - 51.6) < 1e-6, `on Far St (x ${pose?.x})`);
});

test('back to the city: nothing within reach gives null, so the caller can fall back', () => {
  assert.equal(cityReturn({ x: 0, z: 0 }, { edges: [street('Short St', [[0, 0], [0, -20]])] }, buildWorld([]), () => 0), null);
});
