// LC_ALL=C node --test waterfront/california-jump/detail.spec-node.mjs
// Full detail for the California jump's 4K trailer takes (cablecar-4k-2): only ?trailer=california-jump.
import assert from 'node:assert/strict';
import test from 'node:test';
import { trailerDetail, installDetail, DETAIL, CROSSING } from './detail.mjs';
import { bystanderSpots, PAVEMENT_OFF, POWELL_U, POWELL_CLEAR } from './people-plan.mjs';
import { CAL_CREST } from './crest.mjs';
import { fleetTier, FLEET_TIER_OVERRIDE } from '../fleet-tiers.mjs';

const q = (s) => new URLSearchParams(s);

test('only ?trailer=california-jump asks for detail; detail=0 turns it off', () => {
  assert.equal(trailerDetail(q('')), null);
  assert.equal(trailerDetail(q('quality=cinema')), null);
  assert.equal(trailerDetail(q('trailer=cablecar-jump')), null);
  assert.equal(trailerDetail(q('trailer=california-jump&detail=0')), null);
  const d = trailerDetail(q('trailer=california-jump&cam=tight'));
  assert.ok(d.cars.range >= 200 && d.cars.max >= 48 && d.riders >= 200 && d.fleetNear >= 200);
});

test('install: one zone round the shot, the near source, the tier rule; nothing without detail', () => {
  const zones = [], source = { near: false }, tiers = { nearUnder: 0 };
  assert.equal(installDetail(null, { zones, source, tiers }), null);
  assert.deepEqual([zones.length, source.near, tiers.nearUnder], [0, false, 0]);
  installDetail(trailerDetail(q('trailer=california-jump')), { zones, source, tiers });
  installDetail(trailerDetail(q('trailer=california-jump')), { zones, source, tiers });
  assert.equal(zones.length, 1);
  const [x0, z0, x1, z1] = zones[0].box;
  // the crossing and the tight camera (95 m up the hill, west) are inside
  for (const [x, z] of [[CROSSING.x, CROSSING.z], [-1442, 397]]) assert.ok(x > x0 && x < x1 && z > z0 && z < z1);
  assert.equal(source.near, true);
  assert.equal(tiers.nearUnder, DETAIL.fleetNear);
});

test('fleet tiers: the override gives the near tier inside its range only; off it is the game rule', () => {
  assert.equal(FLEET_TIER_OVERRIDE.nearUnder, 0);
  assert.equal(fleetTier(150), 2);
  FLEET_TIER_OVERRIDE.nearUnder = 200;
  try {
    assert.equal(fleetTier(150, 2), 0);
    assert.equal(fleetTier(250), 2);
  } finally { FLEET_TIER_OVERRIDE.nearUnder = 0; }
  assert.equal(fleetTier(60), 1);
});

test('bystanders: on both pavements, between the crossing and the lens, facing across', () => {
  const s = bystanderSpots(10);
  assert.equal(s.length, 10);
  assert.ok(s.some((p) => p.off > 0) && s.some((p) => p.off < 0));
  for (const p of s) {
    assert.ok(Math.abs(Math.abs(p.off) - PAVEMENT_OFF) < 1, JSON.stringify(p));
    assert.ok(p.u > 10 && p.u < 90);
    assert.ok(Math.abs(p.turn) < 0.7);
  }
});

test('bystanders: nobody in the Powell St roadway or on its crossings (race cars come through)', () => {
  assert.equal(POWELL_U, CAL_CREST.table[0]);
  assert.ok(POWELL_CLEAR >= 10);
  for (const p of bystanderSpots(10)) assert.ok(p.u - POWELL_U >= POWELL_CLEAR, JSON.stringify(p));
});
