// node --test waterfront/fleet-tiers.spec-node.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fleetTier, tierSlots, FLEET_TIER_EDGES_M, FLEET_TIER_HYSTERESIS_M } from './fleet-tiers.mjs';

test('a first look picks the plain band', () => {
  assert.equal(fleetTier(5), 0);
  assert.equal(fleetTier(24.9), 0);
  assert.equal(fleetTier(25), 1);
  assert.equal(fleetTier(89.9), 1);
  assert.equal(fleetTier(90), 2);
  assert.equal(fleetTier(300), 2);
});

test('a car on a band edge keeps its tier until it is past the hysteresis', () => {
  const [near, far] = FLEET_TIER_EDGES_M,
    [hn, hf] = FLEET_TIER_HYSTERESIS_M;
  assert.equal(fleetTier(near + hn - 0.1, 0), 0, 'near stays near just past 25 m');
  assert.equal(fleetTier(near + hn + 0.1, 0), 1);
  assert.equal(fleetTier(near - hn + 0.1, 1), 1, 'middle stays middle just inside 25 m');
  assert.equal(fleetTier(near - hn - 0.1, 1), 0);
  assert.equal(fleetTier(far + hf - 0.1, 1), 1);
  assert.equal(fleetTier(far + hf + 0.1, 1), 2);
  assert.equal(fleetTier(far - hf + 0.1, 2), 2);
  assert.equal(fleetTier(far - hf - 0.1, 2), 1);
  assert.equal(fleetTier(200, 0), 2, 'a jump across both edges lands on the far tier');
  assert.equal(fleetTier(3, 2), 0);
});

test('a car that wobbles across an edge does not flicker', () => {
  for (const [edge, h] of FLEET_TIER_EDGES_M.map((e, k) => [e, FLEET_TIER_HYSTERESIS_M[k]])) {
    let tier, swaps = 0;
    for (let k = 0; k < 400; k++) {
      const next = fleetTier(edge + Math.sin(k * 0.37) * h * 0.9, tier);
      if (tier !== undefined && next !== tier) swaps++;
      tier = next;
    }
    assert.equal(swaps, 0, `no swap at the ${edge} m edge`);
  }
});

test('missing tier files collapse onto the middle source', () => {
  const mid = {}, near = {}, far = {};
  assert.deepEqual(tierSlots([mid, mid, mid]), { unique: [mid], slot: [0, 0, 0] });
  assert.deepEqual(tierSlots([near, mid, mid]), { unique: [near, mid], slot: [0, 1, 1] });
  assert.deepEqual(tierSlots([mid, mid, far]), { unique: [mid, far], slot: [0, 0, 1] });
  assert.deepEqual(tierSlots([near, mid, far]), { unique: [near, mid, far], slot: [0, 1, 2] });
});

test('the views load tiers through family-models.js and keep instancing and tint', () => {
  const read = (f) => fs.readFileSync(new URL(f, import.meta.url), 'utf8');
  const family = read('./family-models.js'),
    parked = read('./parked-view.js'),
    traffic = read('./traffic-view.js');
  assert.match(family, /export function vehicleFamily\(id\)/, 'the single-file loader stays for other users');
  assert.match(family, /export function vehicleFamilyTiers\(id\)/);
  assert.match(family, /near: near \?\? mid, mid, far: far \?\? mid/);
  // The start waits only for the far tier file; the three tiers come after the menu is playable.
  assert.match(family, /export const vehicleFamilyStarter = \(id\) => vehicleFamilyFar\(starterFamily\(id\)\)/);
  assert.match(parked, /vehicleFamilyStarter\(cars\[0\]\.model\.id\)/);
  assert.match(parked, /vehicleFamilyTiers\(first\.cars\[0\]\.model\.id\)/);
  assert.match(traffic, /vehicleFamilyStarter\(v\.model\.id\)/);
  assert.match(parked, /new T\.InstancedMesh\(o\.geometry, mat, size\)/);
  // The tint is written per car into the view-culled instance list (src/render/pass-cull.ts CulledSet).
  assert.match(parked, /own\.setColor\(k, set\.count, color\)/);
  assert.match(parked, /fleetTier\(Math\.sqrt\(d2\), tierOf\.get\(v\)\)/);
  assert.match(traffic, /vehicleFamilyTiers\(v\.model\.id\)/);
  assert.match(traffic, /fleetTier\(distance, car\.tier\)/);
});
