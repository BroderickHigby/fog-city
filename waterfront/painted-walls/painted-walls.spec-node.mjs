import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { meshGroundHeight } from '../../src/sim/world.ts';
import { prepareWorld } from '../world.mjs';
import { cleanRing } from '../city-air/roof-detail.mjs';
import { EXCLUDED_IDS } from '../street-life/excluded-ids.mjs';
import { planBuilding, roadIndex, streetFacing } from '../street-life/plan.mjs';
import { PAINTINGS, WALL, paintedSides, paintingShape } from './plan.mjs';
import { WALLS } from './walls.mjs';
import { wallPaint, wallsGeometry } from './index.js';

const tiles = new URL('../../public/tiles/sf/', import.meta.url), json = (name) => JSON.parse(readFileSync(new URL(name, tiles), 'utf8'));
const { world, roads } = prepareWorld(readFileSync(new URL('world.colliders.bin', tiles)), json('roads.json'), json('boundary.json'));
const index = roadIndex(roads), records = new Map(world.tiles.flatMap((t) => t.buildings.map((b) => [b.id, b])));
const middle = (w) => [(w.a[0] + w.b[0]) / 2, (w.a[1] + w.b[1]) / 2];

test('many walls in many districts, most in the Mission, apart from each other', () => {
  const by = Map.groupBy(WALLS, (w) => w.district);
  assert.ok(WALLS.length >= 60, String(WALLS.length)); assert.ok(by.size >= 6); assert.ok(by.get('Mission').length >= 20);
  assert.equal(new Set(WALLS.map((w) => w.id)).size, WALLS.length);
  for (const v of WALLS) for (const w of WALLS) if (v !== w) {
    const [a, b] = middle(v), [c, d] = middle(w), far = Math.hypot(a - c, b - d);
    assert.ok(far >= WALL.apart - 0.1, `${v.id} and ${w.id} are ${far.toFixed(0)} m apart`);
    if (v.art === w.art) assert.ok(far > 305, `the same painting twice within 1,000 feet: ${v.id}, ${w.id}`);
  }
  assert.ok(PAINTINGS.length >= 8); assert.equal(new Set(WALLS.map((w) => w.art)).size, PAINTINGS.length);
});

test('every painting lies on its own wall, faces a street with cars and stays under the roof', () => {
  for (const w of WALLS) {
    const b = records.get(w.id); assert.ok(b, w.id); assert.ok(!EXCLUDED_IDS.has(w.id));
    const pts = cleanRing(b.footprint), p = pts[w.face], q = pts[(w.face + 1) % pts.length], same = (u, v) => Math.hypot(u[0] - v[0], u[1] - v[1]) < 0.02;
    assert.ok((same(p, w.a) && same(q, w.b)) || (same(p, w.b) && same(q, w.a)), `${w.id} is not on its wall`);
    const s = paintingShape(w), len = Math.hypot(p[0] - q[0], p[1] - q[1]), [mx, mz] = middle(w);
    assert.ok(len >= 7.92, `${w.id} is ${len} m`); assert.ok(s.len < len);
    const street = streetFacing(index, mx, mz, (w.b[0] - w.a[0]) / len, (w.b[1] - w.a[1]) / len, s.n[0], s.n[2]);
    assert.ok(street, `${w.id} faces no street`); assert.ok(['arterial', 'collector', 'residential'].includes(roads.edges[street.edge].kind));
    assert.ok(w.top <= b.topY - 0.1 && w.top > b.topY - 0.3, `${w.id}: windows show over the painting`); assert.ok(w.top - w.foot > 4);
    for (let k = 0; k <= 8; k++) {
      const x = w.a[0] + (w.b[0] - w.a[0]) * k / 8 + s.n[0] * 0.3, z = w.a[1] + (w.b[1] - w.a[1]) * k / 8 + s.n[2] * 0.3, g = meshGroundHeight(world, x, z);
      assert.ok(g >= w.low - 0.1 && g <= w.foot + 0.1, `${w.id}: the painting leaves the ground`);
    }
    for (const [u, v] of s.uv) assert.ok(u > 0 && u < 1 && v > 0 && v < 1);
  }
});

test('no door, garage, shop front, stairs or bay stands on a painted wall, and the other sides keep theirs', () => {
  const shops = new Map(); for (const s of json('storefronts.json').storefronts) { if (!shops.has(s.buildingId)) shops.set(s.buildingId, []); shops.get(s.buildingId).push(s); }
  const meta = new Map(readdirSync(tiles).filter((n) => n.endsWith('.collider.json')).flatMap((n) => json(n).buildings.map((b) => [b.id, b.meta])));
  const ctx = { index, shops, ground: (x, z) => meshGroundHeight(world, x, z), district: () => 'Mission', groundFloors: true }, painted = paintedSides(WALLS);
  let before = 0, elsewhere = 0;
  for (const w of WALLS) {
    const b = { ...records.get(w.id), meta: meta.get(w.id) }, s = paintingShape(w), len = Math.hypot(w.b[0] - w.a[0], w.b[1] - w.a[1]);
    const on = (p) => { const x = p.x - w.a[0], z = p.z - w.a[1], along = (x * (w.b[0] - w.a[0]) + z * (w.b[1] - w.a[1])) / len; return Math.abs(x * s.n[0] + z * s.n[2]) < 1 && along > 0 && along < len && Math.sin(p.angle) * s.n[0] + Math.cos(p.angle) * s.n[2] > 0.9; };
    const things = (c) => planBuilding(b, c).pieces.filter((p) => !['cornice', 'tile-roof'].includes(p.piece));
    before += things(ctx).filter(on).length;
    const now = things({ ...ctx, painted });
    assert.deepEqual(now.filter(on).map((p) => p.piece), [], w.id);
    elsewhere += now.length;
  }
  assert.ok(before > 100, String(before)); assert.ok(elsewhere > 100, String(elsewhere));
});

test('one picture under 1 MB, one draw, faces to the street, paint without shine', () => {
  assert.ok(statSync(new URL('./paintings.webp', import.meta.url)).size < 1e6);
  const g = wallsGeometry(WALLS), p = g.attributes.position, n = g.attributes.normal, ix = g.index.array;
  assert.equal(ix.length, WALLS.length * 6);
  for (let i = 0; i < ix.length; i += 3) {
    const [a, b, c] = [ix[i], ix[i + 1], ix[i + 2]], e = (u, v) => [p.getX(v) - p.getX(u), p.getY(v) - p.getY(u), p.getZ(v) - p.getZ(u)], [ax, ay, az] = e(a, b), [bx, by, bz] = e(a, c);
    assert.ok((ay * bz - az * by) * n.getX(a) + (ax * by - ay * bx) * n.getZ(a) > 0, 'a painting faces into the house');
  }
  assert.ok(wallPaint(null).roughness > 0.8);
});
