// Postcard pass (2026-11-30): Steiner Street at Postcard Row. Run: LC_ALL=C node --test waterfront/alamo-square/steiner.spec-node.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { CORNER_APARTMENTS, STEINER_LAMPS, LAMP_REACH, lampYaw, lampPoints, parkingSlots, slotPose } from './steiner-plan.mjs';
import { HOUSES, REPLACED_IDS, streetPoint, ALONG, TOWARD } from './site.mjs';
import { TRUCK_AT } from '../ice-cream-truck/site.mjs';
import { buildCornerApartments } from './corner-apartments.js';

test('the corner apartments stand south of 710 on their own footprint, not on a row house', () => {
  const last = HOUSES[HOUSES.length - 1];
  assert.equal(last.address, '710 Steiner');
  assert.ok(CORNER_APARTMENTS.s0 > last.s1, 'starts after 710');
  assert.ok(CORNER_APARTMENTS.s1 < 104 - 8.5, 'ends before the Hayes sidewalk');
  assert.ok(!REPLACED_IDS.includes(CORNER_APARTMENTS.footprint));
});

test('the corner apartments: seven floors over a garage storey, near and far tiers within budget', () => {
  const b = buildCornerApartments({ datum: 67.4, lowest: 66.6 });
  assert.equal(b.floors, 7);
  assert.ok(b.H > 25 && b.H < 29, `height ${b.H}`);
  const tris = (set) => Object.values(set).reduce((n, m) => n + m.triangles, 0);
  const near = tris(b.near), far = tris(b.far);
  assert.ok(near > 3000 && near < 30000, `near ${near}`);
  assert.ok(far < 1200, `far ${far}`);
  // Some rooms are lit at night, not all of them.
  const g = b.near.glass, lit = g.l.filter((v) => v === 1).length, all = g.l.length;
  assert.ok(lit / all > 0.15 && lit / all < 0.6, `lit share ${(lit / all).toFixed(2)}`);
});

test('lamps stand on the park sidewalk and reach over the street', () => {
  assert.ok(STEINER_LAMPS.length >= 4);
  for (const l of STEINER_LAMPS) {
    assert.ok(l.d < -5.5 && l.d > -8.5, 'behind the park curb');
    const { foot, lens } = lampPoints(l);
    assert.ok(Math.hypot(lens[0] - foot[0], lens[1] - foot[1]) - LAMP_REACH < 1e-6);
  }
  // Model -z (the arm) points east across Steiner, toward the row.
  const y = lampYaw(), arm = [-Math.sin(y), -Math.cos(y)], east = [-TOWARD[0], -TOWARD[1]];
  assert.ok(arm[0] * east[0] + arm[1] * east[1] > 0.999);
});

test('parked cars: both curbs, clear of the ice cream truck, facing with traffic', () => {
  const slots = parkingSlots();
  assert.ok(slots.filter((s) => s.side === 'W').length >= 8);
  assert.ok(slots.filter((s) => s.side === 'E').length >= 2);
  // The truck moved to Hayes (followups-1, ice-cream-truck/site.mjs): no car stands within 6.5 m of it.
  assert.ok(slots.every((s) => { const p = slotPose(s, 1.85); return Math.hypot(p.x - TRUCK_AT[0], p.z - TRUCK_AT[1]) > 6.5; }), 'clear of the truck');
  assert.equal(new Set(slots.map((s) => s.id)).size, slots.length);
  for (const s of slots) {
    const p = slotPose(s, 1.85), fwd = [Math.sin(p.heading), -Math.cos(p.heading)];
    const along = fwd[0] * ALONG[0] + fwd[1] * ALONG[1];
    assert.ok(s.side === 'W' ? along > 0.999 : along < -0.999, 'faces with traffic');
    // Car centre within the carriageway, beside the curb.
    const c = streetPoint(s.s, 0), off = Math.hypot(p.x - c[0], p.z - c[1]);
    assert.ok(off > 3.8 && off < 4.7, `offset ${off}`);
  }
});
