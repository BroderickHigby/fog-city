// Lombard Street's crooked block: the plan (site.mjs), the road graph and kerb-line corrections, the budgets.
// LC_ALL=C node --test waterfront/lombard/lombard.spec-node.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { prepareWorld } from '../world.mjs';
import { meshGroundHeight } from '../../src/sim/world.ts';
import { segmentCrossesWall } from '../../src/sim/boundary.ts';
import { toLocal } from '../../src/geo/project.ts';
import { CURB_BASE_LIFT } from '../curbs.mjs';
import { CHALLENGES } from '../playground/challenges.mjs';
import * as site from './site.mjs';
import { Mesher } from './mesher.js';
import { buildStreet, buildStreetFar } from './street.js';
import { shrubPlan } from './gardens.js';
import { HOUSES, buildHouse, buildHouseFar } from './houses.js';
import { QUEUE_SLOTS, lombardQueueCars } from './queue.mjs';

const read = (file) => fs.readFileSync(new URL('../../public/tiles/sf/' + file, import.meta.url));
const sourceRoads = JSON.parse(read('roads.json'));
const { world, roads } = prepareWorld(new Uint8Array(read('world.colliders.bin')), sourceRoads, JSON.parse(read('boundary.json')));
const ground = (x, z) => meshGroundHeight(world, x, z);
/** Distance of a street point from the centre line (its segments). */
function offCentre(u, v) {
  let best = Infinity;
  for (let i = 1; i < site.CENTRE.length; i++) {
    const a = site.CENTRE[i - 1], b = site.CENTRE[i], du = b.u - a.u, dv = b.v - a.v;
    const t = Math.max(0, Math.min(1, ((u - a.u) * du + (v - a.v) * dv) / (du * du + dv * dv)));
    best = Math.min(best, Math.hypot(u - a.u - du * t, v - a.v - dv * t));
  }
  return best;
}

test('the centre line: eight bends, alternately north and south, downhill all the way, through the Montclair node', () => {
  assert.equal(site.BENDS.length, 8);
  site.BENDS.forEach((b, i) => assert.equal(b.side, i % 2 ? -1 : 1));
  for (let i = 1; i < site.CENTRE.length; i++) assert.ok(site.CENTRE[i].u > site.CENTRE[i - 1].u, 'station ' + i);
  assert.ok(site.ROAD_LENGTH > 165 && site.ROAD_LENGTH < 190, 'the real roadway is about 180 m: ' + site.ROAD_LENGTH);
  const d = offCentre(...site.MONTCLAIR_NODE);
  assert.ok(d < 0.03, 'Montclair node ' + d.toFixed(2) + ' m off the centre line');
  // the hill: about 27 %, so the roadway's own grade is about 17 %
  const top = site.fromUV(15, 2), bottom = site.fromUV(130, 2), fall = ground(...top) - ground(...bottom);
  assert.ok(fall / 115 > 0.22 && fall / 115 < 0.30, 'hill grade ' + (fall / 115).toFixed(3));
});

test('the roadway stays between the two stairways and is 5.2 m wide on the bends', () => {
  for (let u = site.BLOCK_U0; u <= site.BLOCK_U1; u += 0.5) {
    assert.ok(site.northEdge(u) < site.STAIR_NORTH[0] - 0.25, 'north edge at ' + u);
    assert.ok(site.southEdge(u) > site.STAIR_SOUTH[1] + 0.25, 'south edge at ' + u);
  }
  for (const b of site.BENDS) assert.ok(Math.abs(site.northEdge(b.u) - site.southEdge(b.u) - 2 * site.ROAD_HALF) < 0.05);
  assert.equal(site.ROAD_LIFT, CURB_BASE_LIFT, 'the pavers are on the plane the tyres run on');
});

test('the road graph: the two edges follow the roadway, keep their nodes, and are too narrow for the fare dispatch', () => {
  const before = new Map(sourceRoads.edges.map((e) => [e.id, e]));
  for (const e of roads.edges) {
    if (e.id !== site.EDGE_WEST && e.id !== site.EDGE_EAST) continue;
    const src = before.get(e.id);
    assert.deepEqual(e.points[0], src.points[0]);
    assert.deepEqual(e.points[e.points.length - 1], src.points[src.points.length - 1]);
    assert.equal(e.widthM, 4.9);
    for (const [x, z] of e.points) {
      const d = offCentre(...site.toUV(x, z));
      assert.ok(d < 0.03, e.id + ' point off the centre line by ' + d.toFixed(2));
    }
  }
  // the streets around keep their own lines
  for (const id of [site.MONTCLAIR_EDGE, 'c7144000', 'c8268000', 'c8450000']) assert.deepEqual(roads.edges.find((e) => e.id === id).points, before.get(id).points, id);
});

test('the kerb lines: a car keeps to the roadway, and the two ends and the Montclair mouth are open', () => {
  const W = (u, v) => site.fromUV(u, v);
  const inBlock = site.CENTRE.filter((p) => p.u > site.BLOCK_U0 + 1 && p.u < site.BLOCK_U1 - 1);
  for (let i = 1; i < inBlock.length; i++) assert.equal(segmentCrossesWall(world.walls, ...W(inBlock[i - 1].u, inBlock[i - 1].v), ...W(inBlock[i].u, inBlock[i].v)), false, 'the centre line is free at ' + inBlock[i].u.toFixed(1));
  let blocked = 0, tried = 0;
  for (const p of inBlock) for (const side of [1, -1]) {
    const d = side * (site.halfWidthAt(p.s) + 0.8), u = p.u - p.dv * d, v = p.v + p.du * d;
    if (side > 0 && u > site.MONTCLAIR.road[0] - 1 && u < site.MONTCLAIR.gap[1] + 1) continue;
    tried++;
    if (segmentCrossesWall(world.walls, ...W(p.u, p.v), ...W(u, v))) blocked++;
  }
  assert.ok(blocked / tried > 0.97, 'kerb lines stop ' + blocked + ' of ' + tried + ' ways off the roadway');
  // in at Hyde, out at Leavenworth, and up Montclair Terrace
  assert.equal(segmentCrossesWall(world.walls, ...W(-6, 0), ...W(6, 0)), false);
  assert.equal(segmentCrossesWall(world.walls, ...W(site.LENGTH - 9, 0), ...W(site.LENGTH + 4, 0)), false);
  const mid = (site.MONTCLAIR.road[0] + site.MONTCLAIR.road[1]) / 2 + 2;
  assert.equal(segmentCrossesWall(world.walls, ...W(mid, site.northEdge(mid) - 1), ...W((site.MONTCLAIR.gap[0] + site.MONTCLAIR.gap[1]) / 2, site.MONTCLAIR.v + 2)), false);
});

test('street paint: no crossing and no asphalt patch lies on the bricks; Hyde and Leavenworth keep theirs', () => {
  const source = JSON.parse(read('street-markings.json')), out = site.correctLombardMarkings(source);
  const ids = ['n25565000', 'n25530000', 'n25568000'];
  source.junctions.forEach((j, i) => { if (!ids.includes(j.id)) assert.equal(out.junctions[i], j); });
  for (const id of ids) {
    const was = source.junctions.find((j) => j.id === id), j = out.junctions.find((o) => o.id === id);
    j.legs.forEach((l, i) => { if ([site.EDGE_WEST, site.EDGE_EAST].includes(l[0])) assert.deepEqual([l[7], l[8], l[9]], ['', 0, 0]); else if (id !== 'n25568000') assert.equal(l, was.legs[i]); });
    for (let i = 0; i < j.ring.length; i += 2) {
      const [u, v] = site.toUV(j.x + j.ring[i], j.z + j.ring[i + 1]);
      assert.ok(u < site.HYDE_KERB_U + 0.02 || u > site.LEAVENWORTH_KERB_U - 0.02 || v > site.MONTCLAIR.v - 0.02, `${id} asphalt at ${u.toFixed(1)}, ${v.toFixed(1)}`);
    }
  }
  assert.ok(out.junctions.find((j) => j.id === 'n25565000').ring.length > 30, 'the Hyde crossing keeps its asphalt');
});

test('the planting: at least 300 hydrangeas, none on the roadway, the stairs or the Montclair mouth', () => {
  const plan = shrubPlan();
  assert.ok(plan.length >= 300, plan.length + ' shrubs');
  for (const s of plan) {
    assert.ok(!site.onRoad(s.u, s.v) && !site.inMontclair(s.u, s.v), 'shrub at ' + s.u.toFixed(1) + ', ' + s.v.toFixed(1));
    assert.ok(s.v < site.STAIR_NORTH[0] && s.v > site.STAIR_SOUTH[1]);
    assert.ok(s.r > 0.35 && s.lift >= 0.15 && s.lift <= 0.86);
  }
});

test('the block is built in small steps: a few plants of the flower beds at a time, the same beds as in one go', async (t) => {
  // (it is built while one drives toward it, a few milliseconds after each frame: air-perf/start-queue.js.
  // The beds were one step of 0.1 to 0.2 s: 468 plants with 64,000 flower heads and leaves.)
  const T = await import('three'), { lombardSteps } = await import('./index.js');
  const { createHydrangeas, hydrangeaSteps, shrubPlanSteps } = await import('./gardens.js'), { createMaterials } = await import('./materials.js');
  const paint = T.InstancedMesh.prototype.setColorAt; // (each plant, head and leaf gets its color once; three's constructor sets matrices too)
  t.after(() => { T.InstancedMesh.prototype.setColorAt = paint; });
  let painted = 0, most = 0, all = 0;
  T.InstancedMesh.prototype.setColorAt = function (...args) { painted++; return paint.apply(this, args); };
  for (const steps = lombardSteps(new T.Scene(), world, { ground }); ;) {
    painted = 0;
    const { done } = steps.next();
    most = Math.max(most, painted); all += painted;
    if (done) break;
  }
  assert.ok(all > 60000, all + ' plants, heads and leaves');
  assert.ok(most <= 700, most + ' of them in one step');
  assert.ok([...shrubPlanSteps()].length >= 15, 'and the places of the plants are looked for row by row');

  // two builds at the same time, step by step: what one keeps over a pause the other does not touch
  const pair = [0, 1].map(() => hydrangeaSteps(createMaterials(), ground)), built = [];
  while (built.length < 2) { const r = pair.map((steps) => steps.next()); if (r[0].done) built.push(...r.map((one) => one.value)); }
  const parts = (h) => { const list = []; h.group.traverse((o) => list.push(o)); return list; };
  const bytes = (a) => Buffer.from(a.array.buffer, a.array.byteOffset, a.array.byteLength);
  const atOnce = createHydrangeas(createMaterials(), ground), want = parts(atOnce);
  for (const h of built) {
    assert.deepEqual([h.shrubs, h.heads, h.triangles, h.headTriangles, h.plan], [atOnce.shrubs, atOnce.heads, atOnce.triangles, atOnce.headTriangles, atOnce.plan]);
    const got = parts(h);
    assert.equal(got.length, want.length);
    got.forEach((o, i) => {
      assert.deepEqual([o.name, o.count, o.position.toArray()], [want[i].name, want[i].count, want[i].position.toArray()]);
      if (o.isInstancedMesh && o.count) for (const key of ['instanceMatrix', 'instanceColor']) assert.ok(bytes(o[key]).equals(bytes(want[i][key])), `${o.name} ${i}: ${key}`);
    });
  }
});

test('the houses stand on the city footprints, and the block keeps to its triangle budgets', () => {
  const records = new Map(world.tiles.flatMap((t) => t.buildings ?? []).map((b) => [b.id, b]));
  assert.equal(new Set(HOUSES.map((h) => h.id)).size, HOUSES.length);
  assert.deepEqual(HOUSES.map((h) => h.id).sort(), [...site.HOUSE_IDS.north, ...site.HOUSE_IDS.south].sort());
  const m = { paving: new Mesher(), stone: new Mesher(), planting: new Mesher(), wall: new Mesher(), roof: new Mesher(), metal: new Mesher(), glass: new Mesher() };
  const far = { far: new Mesher() };
  buildStreet(m, ground);
  for (const spec of HOUSES) {
    const rec = records.get(spec.id);
    assert.ok(rec, 'footprint ' + spec.id);
    const [, v] = site.toUV(rec.footprint[0][0], rec.footprint[0][1]);
    assert.equal(Math.sign(v - 2), spec.side, spec.addr + ' is on its side of the street');
    const r = buildHouse(m, spec, rec, ground, []);
    assert.ok(r.nF >= 1 && r.nF <= 5);
    buildHouseFar(far.far, spec, rec, ground);
  }
  buildStreetFar(far, ground);
  const meshers = Object.values(m).filter((x) => x instanceof Mesher);
  for (const mesher of meshers) assert.ok(mesher.p.every(Number.isFinite));
  assert.ok(m.blobs.length > 20, 'the bougainvillea on 1040');
  const near = meshers.reduce((n, x) => n + x.triangles, 0) + shrubPlan().length * 56 + m.blobs.length * 56;
  assert.ok(near > 30000 && near < 150000, 'near tier ' + near + ' triangles (models and modelled flower heads come on top, near the camera only)');
  assert.ok(far.far.triangles < 3000, 'far tier ' + far.far.triangles);
});

test('the queue waits on Lombard west of Hyde, and the drift zone and the postcards are on the block', () => {
  for (const [u, v] of QUEUE_SLOTS.slice(0, -1)) assert.ok(u < -10 && v < 0 && v > -4);
  const cars = lombardQueueCars(world);
  assert.ok(cars.length >= QUEUE_SLOTS.length - 1, cars.length + ' cars');
  for (const c of cars) assert.ok(!site.onRoad(...site.toUV(c.state.x, c.state.z)), 'no parked car on the bends');
  const drift = CHALLENGES.find((c) => c.id === 'drift-lombard');
  const at = toLocal(drift.at.lat, drift.at.lon), [u, v] = site.toUV(at.x, at.z);
  assert.ok(u > 40 && u < 100 && Math.abs(v) < 12, 'drift zone centre at ' + u.toFixed(0) + ', ' + v.toFixed(0));
  assert.ok(drift.radius >= site.LENGTH / 2 + 5, 'the ring holds the whole block');
  const cards = JSON.parse(fs.readFileSync(new URL('../../scripts/qa/waterfront/postcards.json', import.meta.url), 'utf8'));
  for (const id of ['lombard', 'lombard-bottom']) {
    const card = cards.find((c) => c.id === id);
    assert.ok(card, 'postcard ' + id);
    const [eu, ev] = site.toUV(card.pose[0], card.pose[2]);
    assert.ok(eu > -15 && eu < site.LENGTH + 20 && Math.abs(ev) < 20, id + ' camera at ' + eu.toFixed(0) + ', ' + ev.toFixed(0));
  }
});
