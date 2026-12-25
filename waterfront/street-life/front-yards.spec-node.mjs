// Houses behind a front yard, houses close to a road and apartment towers have a front: a door, and what goes with it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { builtAt, districtLookup, planBuilding, roadIndex, FRONT_YARD_M } from './plan.mjs';
import { EXCLUDED_IDS } from './excluded-ids.mjs';
import { cleanRing, edgePaint } from '../city-air/roof-detail.mjs';
import { decodeColliderPack } from '../../src/sim/pack.ts';

const tiles = new URL('../../public/tiles/sf/', import.meta.url), json = (f) => JSON.parse(readFileSync(new URL(f, tiles), 'utf8'));
const box = (pts) => { const xs = pts.map((p) => p[0]), zs = pts.map((p) => p[1]); return [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)]; };
const house = (id, z0, h = 9, x0 = 0, w = 8) => ({ id, baseY: 0, topY: h, footprint: [[x0, z0], [x0 + w, z0], [x0 + w, z0 + 14], [x0, z0 + 14]] });
// A street along x at z = 0, 10 m wide: its edge is at z = 5.
const street = roadIndex({ edges: [{ id: 'e', kind: 'residential', widthM: 10, points: [[-100, 0], [100, 0]] }] });
const plan = (b, others = []) => planBuilding(b, { index: street, ground: () => 0, district: () => 'Sunset/Parkside', shops: new Map(),
  built: builtAt([b, ...others].map((o) => ({ id: o.id, pts: o.footprint, box: box(o.footprint) }))) }).pieces;
const names = (pieces) => new Set(pieces.map((p) => p.piece.replace(/-.*/, '')));

test('a house behind its front yard has a door on the street side, not behind another house and not far away', () => {
  for (const yard of [3, 8, 12, FRONT_YARD_M - 0.5]) {
    const door = plan(house('a', 5 + yard)).filter((p) => p.piece === 'door');
    assert.equal(door.length, 1, `${yard} m`);
    assert.ok(Math.abs(door[0].z - 5 - yard) < 1e-6 && Math.cos(door[0].angle) < -0.99, 'on the wall that faces the street');
  }
  assert.equal(plan(house('a', 5 + FRONT_YARD_M + 1)).length, 0);
  assert.equal(plan(house('a', 18), [{ id: 'shed', footprint: [[0, 9], [8, 9], [8, 13], [0, 13]] }]).length, 0, 'a building stands in front');
});

test('a house whose wall stands in the road\'s edge has no door, no stairs, no garage and no low bay window', () => {
  for (let i = 0; i < 40; i++) {
    const pieces = plan(house(`t${i}`, 5, 13));
    assert.ok(names(pieces).has('cornice') || names(pieces).has('bay') || names(pieces).has('tile') || pieces.length === 0);
    for (const p of pieces) assert.ok(!['door', 'stairs', 'garage'].includes(p.piece) && (!p.piece.startsWith('bay') || p.y >= 3.3), JSON.stringify(p));
  }
});

test('an apartment tower has one entrance with an awning on its street face, at the foot of the wall', () => {
  const pieces = plan(house('tower', 9, 45, 0, 24));
  assert.deepEqual(pieces.map((p) => p.piece).sort(), ['awning', 'door']);
  assert.ok(pieces.every((p) => Math.abs(p.x - 12) < 1e-6) && pieces.find((p) => p.piece === 'door').y === 0);
});

test('two in three houses paint their bay windows like their walls; stairs and cornices stay light', () => {
  let same = 0, all = 0;
  for (let i = 0; i < 200; i++) {
    const b = house(`p${i}`, 9, 12), paint = [0.5, 0.1, 0.05];
    const ctx = { index: street, ground: () => 0, district: () => 'Haight Ashbury', shops: new Map() };
    const plain = planBuilding(b, ctx).pieces, painted = planBuilding(b, { ...ctx, paintOf: (id) => (id === b.id ? paint : null) }).pieces;
    assert.deepEqual(painted.map((p) => p.piece), plain.map((p) => p.piece));
    painted.forEach((p, k) => {
      if (p.piece.startsWith('bay')) { all++; if (p.color.every((v, c) => v === edgePaint(paint)[c])) same++; else assert.deepEqual(p.color, plain[k].color); }
      if (['stairs', 'cornice', 'door'].includes(p.piece)) assert.deepEqual(p.color, plain[k].color);
    });
  }
  assert.ok(all > 60 && same / all > 0.5 && same / all < 0.85, `${same} of ${all}`);
});

test('city: at least 15,000 more houses have a front, and those that had one keep it', () => {
  const pack = decodeColliderPack(new Uint8Array(readFileSync(new URL('world.colliders.bin', tiles))));
  const index = roadIndex(json('roads.json')), district = districtLookup(json('districts.json')), list = [];
  for (const t of pack.tiles) for (const b of t.buildings) { const pts = b.underY === undefined && cleanRing(b.footprint); if (pts) list.push({ id: b.id, pts, box: box(pts) }); }
  const built = builtAt(list);
  let before = 0, after = 0, lost = 0;
  for (const t of pack.tiles) for (const b of t.buildings) {
    if (EXCLUDED_IDS.has(b.id)) continue;
    const ctx = { index, ground: () => b.baseY, district, shops: new Map() };
    const old = planBuilding(b, ctx).pieces.length > 0, now = planBuilding(b, { ...ctx, built }).pieces.length > 0;
    before += old; after += now; lost += old && !now ? 1 : 0;
  }
  assert.ok(after - before > 15000, `${before} before, ${after} now`);
  assert.equal(lost, 0);
});
