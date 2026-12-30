// The Mission's taco shops, taco carts, salsa dancers and papel picado (issue #725): node --test waterfront/mission/mission.spec-node.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { prepareWorld } from '../world.mjs';
import { meshGroundHeight } from '../../src/sim/world.ts';
import data from './mission.json' with { type: 'json' };
import { MISSION_BOX, WAKE_M, AWNING, PICADO, SALSA, TACO_CARTS, isTaqueria } from './site.mjs';
import { awningQuads, tacoSign, strandFlags, shopFrame } from './build.mjs';
import { placeGroups, PLAN } from '../park-life/places.mjs';
import { ACTIVITIES, castGroup } from '../park-life/activities.mjs';

const tile = (n) => fs.readFileSync(new URL('../../public/tiles/sf/' + n, import.meta.url)), file = (n) => JSON.parse(tile(n + '.json'));
const { roads, world } = prepareWorld(tile('world.colliders.bin'), file('roads'), file('boundary'));
const ground = (x, z) => meshGroundHeight(world, x, z);
const inBox = ([x0, z0, x1, z1], x, z, pad = 0) => x >= x0 - pad && x <= x1 + pad && z >= z0 - pad && z <= z1 + pad;
const buildings = [];
for (const t of world.tiles) for (const b of t.buildings) if (b.footprint.some(([x, z]) => inBox(MISSION_BOX, x, z, 40))) buildings.push(b);
const inPoly = (x, z, p) => { let c = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) { const [xi, zi] = p[i], [xj, zj] = p[j]; if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) c = !c; } return c; };
const inside = (x, z) => buildings.some((b) => inPoly(x, z, b.footprint));
const edges = roads.edges.filter((e) => !e.tunnel && e.points.some(([x, z]) => inBox(MISSION_BOX, x, z, 60)));
const segDist = (x, z, a, b) => { const dx = b[0] - a[0], dz = b[1] - a[1], L = dx * dx + dz * dz, t = L ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / L)) : 0; return Math.hypot(x - a[0] - t * dx, z - a[1] - t * dz); };
/** How far (x, z) stands outside the nearest carriageway (negative: on it). */
const offRoad = (x, z) => { let best = Infinity; for (const e of edges) for (let i = 1; i < e.points.length; i++) best = Math.min(best, segDist(x, z, e.points[i - 1], e.points[i]) - e.widthM / 2); return best; };
const groups = placeGroups(PLAN).filter((g) => g.activity === 'salsa' || g.activity === 'taco-cart');
const toWorld = (g, x, z) => { const c = Math.cos(g.heading), s = Math.sin(g.heading); return [g.x + x * c - z * s, g.z + x * s + z * c]; };

test('taco shops: real taquerias keep their names, and at least 20 more fronts get the taco sign without a name', () => {
  const named = data.shops.filter((s) => s.name), unnamed = data.shops.filter((s) => !s.name);
  assert.ok(named.length >= 7, `${named.length} named taquerias`);
  for (const s of named) assert.ok(isTaqueria(s.name), s.name);
  assert.ok(named.some((s) => s.name === 'La Taqueria'), 'La Taqueria on Mission Street');
  assert.ok(unnamed.length >= 20, `${unnamed.length} more taco fronts`);
  for (const s of unnamed) assert.ok(['restaurant', 'fast-food'].includes(s.category), `${s.id} was a ${s.category}`);
  for (const s of data.shops) assert.ok(inBox(MISSION_BOX, s.x, s.z), `${s.id} outside the Mission`);
  assert.ok(data.shops.filter((s) => tacoSign(s)).length >= 25, 'lit taco signs');
});

test('every awning hangs over a sidewalk: not over the road, not inside a building, under the shop signs', () => {
  for (const s of data.shops) {
    const { fx, fz, wx, wz } = shopFrame(s);
    assert.ok(!inside(wx + fx * 0.5, wz + fz * 0.5), `${s.name ?? s.id}: its door is inside a building`);
    for (const q of awningQuads(s)) for (const [x, y, z] of q.p) {
      assert.ok(offRoad(x, z) > 0.3, `${s.name ?? s.id}: awning over the road at ${x.toFixed(1)}, ${z.toFixed(1)}`);
      // (the edge against the wall may touch it; the front edge stands free)
      if ((x - wx) * fx + (z - wz) * fz >= 0.35) assert.ok(!inside(x, z), `${s.name ?? s.id}: awning inside a building`);
      // the name board starts 2.875 m up and the blade sign 2.79 m up (src/render/storefront-signs.ts)
      assert.ok(y - s.y <= 2.79 && y - s.y > 2.0, `${s.name ?? s.id}: awning at ${(y - s.y).toFixed(2)} m`);
    }
  }
  assert.ok(AWNING.top <= 2.79);
});

test('salsa: at least three groups of couples on the plazas at 24th and 16th, off the road and out of the buildings', () => {
  const salsa = groups.filter((g) => g.activity === 'salsa');
  assert.ok(salsa.length >= 3);
  assert.equal(salsa.length, SALSA.length);
  for (const g of salsa) {
    const ms = castGroup(g), couples = new Set(ms.filter((m) => m.couple != null).map((m) => m.couple));
    assert.ok(couples.size >= 3, 'three couples');
    let turns = 0;
    for (let t = 0; t < 60; t += 0.37) {
      const fr = ACTIVITIES.salsa.frame(g, t, ms);
      fr.members.forEach((st, i) => {
        const [x, z] = toWorld(g, st.x, st.z);
        assert.ok(offRoad(x, z) > 1, `salsa member ${i} at ${x.toFixed(1)}, ${z.toFixed(1)} is on the road`);
        assert.ok(!inside(x, z), `salsa member ${i} inside a building`);
      });
      for (const c of couples) {
        const L = fr.members[ms.findIndex((m) => m.couple === c && m.lead)], F = fr.members[ms.findIndex((m) => m.couple === c && !m.lead)];
        const facing = Math.cos(L.heading - F.heading - Math.PI);
        if (facing < 0.5) turns++;
      }
    }
    assert.ok(turns > 0, 'the followers turn under the raised hands now and then');
  }
});

test('salsa feet: forward on 1, back on 5, on the beat', () => {
  const g = groups.find((q) => q.activity === 'salsa'), ms = castGroup(g), i = ms.findIndex((m) => m.couple === 1 && m.lead);
  const at = (count) => ACTIVITIES.salsa.frame(g, (count - 0.06) / 3 + 8 * 4 / 3, ms).members[i].pose; // a bar of 8 counts lasts 8/3 s
  assert.ok(at(1.5).footL[2] < -0.15, 'the leader\'s left foot forward on 1-2');
  assert.ok(Math.abs(at(3.5).footL[2]) < 0.02, 'closed on 3-4');
  assert.ok(at(5.5).footR[2] > 0.15, 'the right foot back on 5-6');
});

test('taco carts: at least four, on wide sidewalks, never in a lane, a crossing or a building', () => {
  const carts = groups.filter((g) => g.activity === 'taco-cart');
  assert.ok(carts.length >= 4);
  assert.equal(carts.length, TACO_CARTS.length);
  for (const g of carts) {
    // the cart's corners and its umbrella's rim
    for (const [x, z] of [[-0.8, -0.4], [0.8, -0.4], [0.8, 0.4], [-0.8, 0.4], [1.68, 0.25], [0.68, 1.25], [-0.32, 0.25], [0.68, -0.75]]) {
      const [wx, wz] = toWorld(g, x, z);
      assert.ok(offRoad(wx, wz) > 0.25, `cart at ${g.x}, ${g.z} reaches the road`);
      assert.ok(!inside(wx, wz), `cart at ${g.x}, ${g.z} inside a building`);
    }
    const ms = castGroup(g);
    for (let t = 0; t < 40; t += 0.43) ACTIVITIES['taco-cart'].frame(g, t, ms).members.forEach((st, i) => {
      const [x, z] = toWorld(g, st.x, st.z);
      assert.ok(offRoad(x, z) > 0.4, `taco cart member ${i} steps into the road at t=${t.toFixed(1)}`);
      assert.ok(!inside(x, z), `taco cart member ${i} inside a building at t=${t.toFixed(1)}`);
    });
  }
});

test('papel picado crosses 24th Street and Mission Street, tied to walls, high over every vehicle', () => {
  const on = (name) => data.strands.filter((s) => s.street === name).length;
  assert.ok(on('24th St') >= 15, `${on('24th St')} on 24th`);
  assert.ok(on('Mission St') >= 15, `${on('Mission St')} on Mission`);
  data.strands.forEach((st, i) => {
    for (const end of [st.a, st.b]) {
      // the tie is on a wall: a step further out is inside the building
      const dx = end[0] - st.mid[0], dz = end[2] - st.mid[2], L = Math.hypot(dx, dz);
      assert.ok(inside(end[0] + dx / L * 0.3, end[2] + dz / L * 0.3), `strand ${i} is tied to nothing at ${end[0]}, ${end[2]}`);
      assert.ok(end[1] - ground(end[0], end[2]) > 6, `strand ${i} tied low`);
    }
    const flags = strandFlags(st, i);
    assert.ok(flags.length >= 25, `strand ${i}: ${flags.length} flags`);
    for (const f of flags) for (const [x, y, z] of f.p) assert.ok(y - ground(x, z) >= PICADO.clearance, `strand ${i}: a flag ${(y - ground(x, z)).toFixed(2)} m over the street`);
  });
});

test('budget: nothing built or drawn far from the Mission, three draws and under 12,000 triangles near it', async () => {
  const { createMission, boxDistance } = await import('./index.js');
  const scene = { children: [], add(o) { this.children.push(o); } };
  const mission = createMission(scene);
  mission.update({ position: { x: 0, y: 30, z: 0 } }); // the Ferry Building
  assert.equal(mission.info().built, false);
  assert.ok(boxDistance(0, 0) > WAKE_M * 4);
  mission.update({ position: { x: -2180, y: 25, z: 4800 } }); // 24th and Mission
  const info = mission.info();
  assert.equal(info.built, true);
  assert.equal(info.visible, true);
  let draws = 0; mission.root.traverse((o) => { if (o.isMesh || o.isLineSegments) draws++; });
  assert.equal(draws, 3);
  assert.ok(info.triangles < 12000, `${info.triangles} triangles`);
  const bytes = fs.statSync(new URL('./mission.json', import.meta.url)).size;
  assert.ok(bytes < 200 * 1024, `mission.json is ${bytes} bytes`);
});
