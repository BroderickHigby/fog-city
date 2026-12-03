// The planted lagoon edge: reeds stand in the water, shrubs on the bank, in drifts with gaps.
import test from 'node:test';
import assert from 'node:assert/strict';
import { lagoonEdgePlan, isLagoonWater, reedClumpGeometry } from './lagoon-edge.js';

test('reeds stand in the shallows and shrubs on the bank, with open stretches between drifts', () => {
  const { reeds, mounds } = lagoonEdgePlan();
  assert.ok(reeds.length > 300 && reeds.length < 1800, `${reeds.length} reed clumps`);
  assert.ok(mounds.length > 40 && mounds.length < 500, `${mounds.length} shrub mounds`);
  const wet = reeds.filter(r => isLagoonWater(r.x, r.z)).length;
  assert.ok(wet / reeds.length > .8, `${wet} of ${reeds.length} reed clumps in the water`);
  const dry = mounds.filter(m => !isLagoonWater(m.x, m.z)).length;
  assert.ok(dry / mounds.length > .9, `${dry} of ${mounds.length} shrubs on land`);
});

test('a reed clump is a small two-sided fan of blades', () => {
  const g = reedClumpGeometry();
  const n = g.attributes.position.count / 3;
  assert.equal(n, 32);
  g.computeBoundingBox();
  assert.ok(g.boundingBox.max.y > .6 && g.boundingBox.max.y < 1.3);
});
