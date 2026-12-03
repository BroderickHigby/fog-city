// LC_ALL=C node --test waterfront/pier39-night/plan.spec-node.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import grounds from '../pier39/grounds.json' with { type: 'json' };
import { lanternPlan, pointInRing, TOPIARY, LANTERN, SHOP_GLOW } from './plan.mjs';

test('plaza lanterns stand on the apron, clear of the topiary and 8 m apart', () => {
  const spots = lanternPlan();
  assert.ok(spots.length >= 6, String(spots.length));
  for (const [x, z] of spots) {
    assert.ok(pointInRing(x, z, grounds.entranceApron), `${x},${z}`);
    assert.ok(Math.hypot(x - TOPIARY.x, z - TOPIARY.z) >= TOPIARY.clear);
  }
  for (let i = 0; i < spots.length; i++) for (let j = i + 1; j < spots.length; j++) {
    assert.ok(Math.hypot(spots[i][0] - spots[j][0], spots[i][1] - spots[j][1]) >= 8);
  }
  // a spot off the apron or on the topiary is dropped
  assert.deepEqual(lanternPlan(grounds.entranceApron, [[-1300, -1300], [TOPIARY.x, TOPIARY.z]]), []);
  assert.ok(LANTERN.radius > 3 && LANTERN.strength > 0 && Object.keys(SHOP_GLOW).length === 3);
});
