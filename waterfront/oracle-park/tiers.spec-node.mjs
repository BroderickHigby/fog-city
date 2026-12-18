// node --test waterfront/oracle-park/tiers.spec-node.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { FAR_FROM_M, FAR_TO_M, LANDMARK_NAME, alignedY, farNightLevel, useFarTier } from './tiers.mjs';
import { toLocal } from '../../src/geo/project.ts';
import { HOME, SOURCE_RECORDS } from '../ballpark/plan.mjs';

test('the far tier switches with hysteresis', () => {
  assert.ok(FAR_TO_M < FAR_FROM_M);
  assert.equal(useFarTier(false, FAR_FROM_M - 1), false);
  assert.equal(useFarTier(false, FAR_FROM_M + 1), true);
  assert.equal(useFarTier(true, FAR_TO_M + 1), true);
  assert.equal(useFarTier(true, FAR_TO_M - 1), false);
  assert.equal(useFarTier(true, NaN), true);
  assert.equal(useFarTier(false, NaN), false);
});

test('far-tier lights follow the night', () => {
  const table = { light_bridge_lamp: 3.2 };
  assert.equal(farNightLevel(table, 'light_bridge_lamp', 0), 0);
  assert.equal(farNightLevel(table, 'light_bridge_lamp', 1), 3.2);
  assert.equal(farNightLevel(table, 'light_bridge_lamp', 2), 3.2);
  assert.equal(farNightLevel(table, 'light_unknown', 1), 1.5);
  assert.equal(farNightLevel(table, 'light_bridge_lamp', NaN), 0);
});

test('the model field datum lands on the drawn field', () => {
  assert.equal(alignedY(3.6, 4.118, 0.493), 4.118 - 0.493);
  assert.equal(alignedY(3.6, undefined, 0.493), 3.6);
  assert.equal(alignedY(3.6, 4.118, undefined), 3.6);
});

test('the landmark entry stands at home plate, heading 0, and replaces the ballpark records', () => {
  const doc = JSON.parse(readFileSync(new URL('../../content/landmarks.json', import.meta.url), 'utf8'));
  const entry = doc.landmarks.find((l) => 'landmark:' + l.id === LANDMARK_NAME);
  assert.ok(entry, 'content/landmarks.json has oracle-park');
  assert.equal(entry.model, 'models/oracle-park.glb');
  assert.equal(entry.headingDeg, 0);
  const { x, z } = toLocal(entry.lat, entry.lon);
  assert.ok(Math.hypot(x - HOME[0], z - HOME[1]) < 0.05, 'origin at home plate');
  assert.deepEqual([...entry.replacesBuildingIds].sort(), [...SOURCE_RECORDS].sort());
});
