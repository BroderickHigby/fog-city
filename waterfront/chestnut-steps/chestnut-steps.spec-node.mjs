// The Chestnut Street stairway and Culebra Terrace's steps (issue 692): the plan against the game's own ground,
// houses and streets, and the budget.
// LC_ALL=C node --test waterfront/chestnut-steps/chestnut-steps.spec-node.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { prepareWorld } from '../world.mjs';
import { roadGround } from '../crossings/streets.mjs';
import { LATE_SITES } from '../air-perf/start-queue.js';
import * as site from './site.mjs';
import * as cottages from './cottages.mjs';
import { stairPlan, chestnutStepsSteps } from './index.js';
import { runSteps } from '../air-perf/steps.mjs';

const read = (file) => fs.readFileSync(new URL('../../public/tiles/sf/' + file, import.meta.url));
const sourceRoads = JSON.parse(read('roads.json'));
const { world, roads } = prepareWorld(new Uint8Array(read('world.colliders.bin')), sourceRoads, JSON.parse(read('boundary.json')));
const ground = (x, z) => roadGround(world, x, z);
const plan = stairPlan(ground);
const edge = (id) => roads.edges.find((e) => e.id === id);
const inside = ([x, z], ring) => {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, zi] = ring[i], [xj, zj] = ring[j];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) hit = !hit;
  }
  return hit;
};
const near = world.tiles.flatMap((t) => t.buildings).filter((b) => b.footprint.some(([x, z]) => Math.hypot(x + 2495, z + 755) < 90));

test('the stairway runs between the two ends of Chestnut Street that the city records leave apart', () => {
  const foot = edge('c3966000').points[0], head = edge('c3965000').points.at(-1);
  assert.ok(Math.hypot(foot[0] - site.FOOT[0], foot[1] - site.FOOT[1]) < 0.5, 'the foot is the road end above Culebra Ter');
  assert.ok(Math.hypot(head[0] - site.HEAD[0], head[1] - site.HEAD[1]) < 0.7, 'the head is the end of the stub west of Larkin St');
  assert.ok(site.LENGTH > 36 && site.LENGTH < 40, 'about 38 m of slope: ' + site.LENGTH.toFixed(1));
  const rise = plan.north.treads.at(-1).y - plan.wide.treads[0].y;
  assert.ok(rise > 16 && rise < 23, 'about 70 ft of climb: ' + rise.toFixed(1) + ' m');
});

test('Y-shaped: a wide flight from the road end splits into a flight on each side that meets the stub\'s sidewalks', () => {
  const [wide, split, north, south] = site.FLIGHTS;
  assert.equal(wide.name, 'wide');
  assert.ok(wide.v[1] - wide.v[0] >= 5, 'the bottom flight is wide: ' + (wide.v[1] - wide.v[0]) + ' m');
  assert.ok(wide.u[0] < 1, 'it starts at the road end');
  assert.ok(Math.abs(split.u[0] - wide.u[1]) < 1e-9 && Math.abs(north.u[0] - split.u[1]) < 1e-9 && Math.abs(south.u[0] - split.u[1]) < 1e-9, 'one run, no gap');
  assert.ok(split.v[0] <= south.v[0] && split.v[1] >= north.v[1], 'the split spans both side flights');
  for (const f of [north, south]) {
    assert.ok(f.u[1] >= site.LENGTH, f.name + ' reaches the head');
    assert.ok(Math.min(Math.abs(f.v[0]), Math.abs(f.v[1])) >= site.STUB_KERB, f.name + ' stands on a sidewalk of the stub, outside its kerb');
  }
});

test('every tread lies on the game\'s ground: never under it (a high edge set in by at most 12 cm), the middle of its front edge at most 30 cm over it, risers up to 22 cm', () => {
  // (a tread is level; where the slope also falls across it, the skirt on its low side covers the gap: the split, two
  // treads 17 m wide, falls 0.6 m from north to south)
  for (const [name, { frame, treads }] of Object.entries(plan)) {
    treads.forEach((t, i) => {
      for (const u of [t.u0, (t.u0 + t.u1) / 2, t.u1]) for (const v of [t.v0, (t.v0 + t.v1) / 2, t.v1]) {
        const g = ground(...frame.at(u, v)), cut = v === (t.v0 + t.v1) / 2 ? 0.02 : site.EDGE_CUT + 0.02;
        assert.ok(t.y >= g - cut, `${name} tread ${i} under the ground by ${(g - t.y).toFixed(2)} m`);
      }
      const front = t.y - ground(...frame.at(t.u0, (t.v0 + t.v1) / 2));
      assert.ok(front <= (name === 'split' ? 0.6 : 0.3), `${name} tread ${i}: front edge ${front.toFixed(2)} m over the ground`);
      if (i) {
        const rise = t.y - treads[i - 1].y;
        assert.ok(rise >= 0 && rise <= 0.22, `${name} rise ${i}: ${rise.toFixed(3)} m`);
      }
    });
    const rises = treads.slice(1).map((t, i) => t.y - treads[i].y), mean = rises.reduce((a, b) => a + b, 0) / rises.length;
    if (name !== 'split') assert.ok(mean > 0.05, `${name}: a stair, not a ramp (mean rise ${mean.toFixed(3)} m)`);
  }
});

test('the stairs, rails and beds stay off the houses', () => {
  const pts = [];
  for (const { frame, treads } of Object.values(plan)) for (const t of treads) for (const u of [t.u0, t.u1]) for (const v of [t.v0, t.v1]) pts.push(['tread', frame.at(u, v)]);
  for (const [v, u0, u1] of site.RAILS) for (let u = u0; u <= u1; u += 0.5) pts.push(['rail', site.fromUV(u, v)]);
  for (const [u0, u1, v0, v1] of site.BEDS) for (const u of [u0, u1]) for (const v of [v0, v1]) pts.push(['bed', site.fromUV(u, v)]);
  for (let v = site.GUARD.v[0]; v <= site.GUARD.v[1]; v += 0.5) pts.push(['guard', site.fromUV(site.GUARD.u, v)]);
  assert.ok(near.length > 10, 'the houses round the stairway are loaded');
  for (const [what, p] of pts) for (const b of near) assert.ok(!inside(p, b.footprint), `${what} at ${p.map((n) => n.toFixed(1))} inside building ${b.id}`);
});

test('handrails on the flights, and a guard rail across the stub\'s dead end between the side flights', () => {
  const [wide, , north, south] = site.FLIGHTS;
  for (const f of [wide, north, south]) {
    const on = site.RAILS.filter(([v, u0, u1]) => v >= f.v[0] - 0.2 && v <= f.v[1] + 0.2 && u0 < f.u[1] && u1 > f.u[0]);
    assert.ok(on.length >= 2, f.name + ' has rails on both edges');
  }
  assert.ok(site.GUARD.v[0] <= -site.STUB_KERB && site.GUARD.v[1] >= site.STUB_KERB, 'the guard spans the stub\'s roadway');
  assert.ok(site.GUARD.v[0] > south.v[0] && site.GUARD.v[1] < north.v[1], 'and leaves the two flights open');
});

test('Culebra Terrace ends at steps up to the Lombard Street sidewalk', () => {
  const lane = edge('c4545000'), lombard = edge('c8451000');
  // the foot is on the lane's line, the head on Lombard's north sidewalk (between its kerb and the houses)
  const [a, b] = [lane.points[0], lane.points[1]], t = ((site.CULEBRA_STEPS.foot[1] - b[1]) / (a[1] - b[1]));
  const laneX = b[0] + (a[0] - b[0]) * t;
  assert.ok(Math.abs(laneX - site.CULEBRA_STEPS.foot[0]) < 2, 'the steps start where the lane ends: ' + (laneX - site.CULEBRA_STEPS.foot[0]).toFixed(2));
  const [p, q] = lombard.points, dx = q[0] - p[0], dz = q[1] - p[1], len = Math.hypot(dx, dz), [hx, hz] = site.CULEBRA_STEPS.head;
  const off = ((hx - p[0]) * dz - (hz - p[1]) * dx) / len; // + is north of Lombard's centre line
  assert.ok(Math.abs(off) > lombard.widthM / 2 && Math.abs(off) < lombard.widthM / 2 + 3.5, 'the head is on the sidewalk: ' + off.toFixed(2) + ' m from the centre line');
  const top = plan.culebra.treads.at(-1);
  assert.ok(Math.abs(top.y - ground(hx, hz)) < 0.3, 'the top tread meets the sidewalk: ' + (top.y - ground(hx, hz)).toFixed(2));
  assert.ok(plan.culebra.treads.at(-1).y - plan.culebra.treads[0].y > 3, 'they climb');
});

test('the ground, the roads and the colliders are left as they are', () => {
  const again = prepareWorld(new Uint8Array(read('world.colliders.bin')), sourceRoads, JSON.parse(read('boundary.json')));
  assert.equal(again.roads.edges.length, roads.edges.length);
  assert.ok(!roads.edges.some((e) => /stair/i.test(e.kind)), 'no new road kind');
  // the build reads the ground and adds nothing to the world
  const before = JSON.stringify(world.tiles.map((t) => t.buildings.length));
  const scene = { add() {} };
  runSteps(chestnutStepsSteps(scene, world, { quality: 'high', ground }));
  assert.equal(JSON.stringify(world.tiles.map((t) => t.buildings.length)), before);
});

test('budget: under 60,000 triangles, Lombard\'s materials, built late when the player comes near', () => {
  let added = null;
  const r = runSteps(chestnutStepsSteps({ add(o) { added = o; } }, world, { quality: 'high', ground }));
  const info = r.info();
  assert.ok(info.triangles > 2000 && info.triangles < 60000, 'triangles ' + info.triangles);
  const names = new Set();
  added.traverse((o) => { if (o.material) names.add(o.material.name); });
  for (const n of names) assert.match(n, /^lombard:|^chestnut-steps:far$/, 'material ' + n);
  assert.ok(Math.hypot(LATE_SITES.chestnutSteps[0] - site.FOOT[0], LATE_SITES.chestnutSteps[1] - site.FOOT[1]) < 60, 'its late site is the stairway');
  const main = fs.readFileSync(new URL('../main.js', import.meta.url), 'utf8');
  assert.match(main, /startQueue\.later\('chestnut-steps', LATE_SITES\.chestnutSteps/);
  assert.match(main, /'chestnut-steps': \[LATE_SITES\.chestnutSteps, \(\) => import\('\.\/chestnut-steps\/index\.js'\)\]/);
  r.dispose();
});

// Culebra Terrace's houses (issue 692, the alley): cottage fronts and pitched roofs on the city's own footprints.
const area = (ring) => { let a = 0; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) a += (ring[j][0] + ring[i][0]) * (ring[j][1] - ring[i][1]); return Math.abs(a / 2); };
const laneDist = (b) => Math.min(...b.footprint.map(([x, z]) => cottages.nearestOnLane(x, z).d));

test('the lane is Culebra Terrace as the road records have it', () => {
  assert.deepEqual(cottages.LANE[0], edge('c4545000').points.map(([x, z]) => [x, z]));
  assert.deepEqual(cottages.LANE[1], edge('c4546000').points.map(([x, z]) => [x, z]));
});

test('every house that fronts the lane becomes a cottage, and nothing else does', () => {
  const byId = new Map(world.tiles.flatMap((t) => t.buildings).map((b) => [b.id, b]));
  const fronting = [...byId.values()].filter((b) => laneDist(b) <= 6 && area(b.footprint) >= 60).map((b) => b.id).sort();
  assert.deepEqual([...cottages.COTTAGE_IDS].sort(), fronting);
  const r = runSteps(chestnutStepsSteps({ add() {} }, world, { quality: 'high', ground }));
  assert.deepEqual([...r.replacedIds].sort(), fronting, 'the city blocks it replaces');
  assert.equal(r.info().cottages, fronting.length);
  assert.ok(r.info().farTriangles > 0, 'a far shape stands in for them from afar');
  r.dispose();
});

test('each cottage faces the lane and keeps the survey roof height', () => {
  const recs = new Map(world.tiles.flatMap((t) => t.buildings).map((b) => [b.id, b]));
  let added = null;
  const r = runSteps(chestnutStepsSteps({ add(o) { added = o; } }, world, { quality: 'high', ground }));
  cottages.COTTAGE_IDS.forEach((id, i) => {
    const rec = recs.get(id), spec = cottages.cottageSpec(id, rec.footprint, i);
    const cx = rec.footprint.reduce((s, p) => s + p[0], 0) / rec.footprint.length, cz = rec.footprint.reduce((s, p) => s + p[1], 0) / rec.footprint.length;
    const { p } = cottages.nearestOnLane(cx, cz);
    assert.ok(spec.street[0] * (p[0] - cx) + spec.street[1] * (p[1] - cz) > 0, id + ' faces the lane');
    assert.ok(['slate', 'tile'].includes(spec.roof), id + ' has a pitched roof');
  });
  const roof = added.getObjectByName('chestnut-steps:roof'); // (in world coordinates: the near group undoes the LOD's offset)
  roof.geometry.computeBoundingBox();
  const highest = Math.max(...cottages.COTTAGE_IDS.map((id) => recs.get(id).topY)) + 0.225;
  assert.ok(roof.geometry.boundingBox.max.y <= highest + 0.6, 'no roof over the survey: ' + (roof.geometry.boundingBox.max.y - highest).toFixed(2));
  r.dispose();
});
