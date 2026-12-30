// node --test waterfront/harbor-grade/harbor-grade.spec-node.mjs
// The Marina harbor grade on the shipped SF world: flat decks one curb above the road plane, tyre
// contact equal to the drawn deck, decks meeting the route's raised strip, a flat road plane under
// the cab up to the railing, water against every wall face, lawns and streets left unpaved, a
// railing a cab cannot pass, the harbor's boats and gangways kept, and the mesh budget.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { prepareWorld } from '../world.mjs';
import { meshGroundHeight, pointInPolygon } from '../../src/sim/world.ts';
import { segmentCrossesWall } from '../../src/sim/boundary.ts';
import { grassShapes } from '../../src/render/grass.ts';
import { makeCurbs, CURB_BASE_LIFT, CURB_HEIGHT, CURB_WIDTH } from '../curbs.mjs';
import { planHarbor } from '../harbor/plan.mjs';
import surfacesJson from '../landscape/surfaces.json' with { type: 'json' };
import {
  buildGradeModel, gradeModelSteps, runsOf, kerbLines, gradeHarborWorld, harborGradeSteps, ungradeHarborWorld, originalGround, harborSurfaces, railingCircles, circleIndex, streetTest, entranceTest, stationAt,
  DECK_LIFT, LOT_LIFT, WATER_FLOOR, WALL_FOOT, BANK_BAND, RAIL, STATION_M,
} from './grade.mjs';
import { siteGeometry, siteChunks, lotGeometry, railingGeometry, triangulate } from './geometry.mjs';
import { SITES, LOTS } from './sites.mjs';
import { harborCurbCut } from './cuts.mjs';
import { createNeighborhoodCurbs } from '../neighborhood-curbs.mjs';
import * as T from 'three';
import { createHarborGrade } from './index.js';

const read = (f) => fs.readFileSync(new URL('../../public/tiles/sf/' + f, import.meta.url));
const rawRoads = JSON.parse(read('roads.json')), boundary = JSON.parse(read('boundary.json'));
const fresh = () => prepareWorld(read('world.colliders.bin'), rawRoads, boundary);
// world.mjs grades the harbor itself once wired; the tests start from the ungraded lattice.
const ungraded = () => { const w = fresh(); ungradeHarborWorld(w.world); return w; };
const base = ungraded();
const { world, roads, route } = ungraded();
const graded = gradeHarborWorld(world, roads);
const model = graded.model;
const ground = (x, z) => meshGroundHeight(world, x, z);
const surf = harborSurfaces(model, world, ground);
const onStreet = streetTest(roads);
const routeCurbs = makeCurbs(route, roads, world);

/** Points on every deck: per station, across the deck at 0.6 m .. width - 0.2. */
function deckSamples(site, every = 3) {
  const out = [];
  site.stations.forEach((s, i) => {
    if (i % every || i < 3 || i > site.stations.length - 4) return;
    for (let d = 0.6; d <= s.width - 0.2; d += 1.1) out.push({ s, d, x: s.x + s.nx * d, z: s.z + s.nz * d });
  });
  return out;
}

test('both basins have a traced wall with a deck along it', () => {
  assert.deepEqual(model.sites.map((s) => s.id), ['west', 'east']);
  const west = model.sites[0], east = model.sites[1];
  assert.ok(west.length > 430 && west.length < 470, `West Harbor wall ${west.length}`);
  assert.ok(east.length > 210 && east.length < 240, `East Harbor wall ${east.length}`);
  for (const site of model.sites) {
    for (let i = 1; i < site.stations.length; i++) {
      const a = site.stations[i - 1], b = site.stations[i];
      const chord = Math.hypot(b.x - a.x, b.z - a.z);
      assert.ok(chord > STATION_M * 0.75 && chord < STATION_M * 1.05, `${site.id} station spacing ${chord.toFixed(3)} at ${i}`);
      // The inner edge advances with the wall: the ribbon never folds back on itself.
      assert.ok((b.ix - a.ix) * a.tx + (b.iz - a.iz) * a.tz > 0, `${site.id} deck folds at station ${i}`);
    }
    for (const s of site.stations) assert.ok(s.width >= 1.2 && s.width <= SITES.find((q) => q.id === site.id).maxWidth + 1e-9);
  }
  // Marina Blvd's promenade reaches the route's kerb along most of the West Harbor.
  const kerb = west.stations.filter((s) => s.kind === 'kerb');
  assert.ok(kerb.length > 350, `kerb stations ${kerb.length}`);
});

test('decks are flat, one curb above the road plane, and tyre contact is the drawn deck', () => {
  for (const site of model.sites) {
    for (const p of deckSamples(site)) {
      const at = model.deckAt(p.x, p.z);
      assert.ok(at, `${site.id} deck sample off the deck at ${p.x.toFixed(1)},${p.z.toFixed(1)}`);
      const top = surf.deckTop(p.x, p.z), g = ground(p.x, p.z);
      assert.ok(top >= g + DECK_LIFT - 1e-6, 'deck below its curb height over the ground');
      assert.ok(Math.abs(surf.contact(p.x, p.z) - (top - g - CURB_BASE_LIFT)) < 1e-9);
      assert.ok(Math.abs(surf.contact(p.x, p.z) - CURB_HEIGHT) < 0.04, `${site.id} contact ${surf.contact(p.x, p.z)} at ${p.x.toFixed(1)},${p.z.toFixed(1)}`);
    }
    // Across any station the deck varies by at most 15 cm (a drainage fall toward the water).
    site.stations.forEach((s, i) => {
      if (i % 5 || i < 3 || i > site.stations.length - 4) return;
      const ys = [];
      for (let d = 0.6; d <= s.width - 0.2; d += 0.8) ys.push(surf.deckTop(s.x + s.nx * d, s.z + s.nz * d));
      assert.ok(Math.max(...ys) - Math.min(...ys) < 0.15, `${site.id} cross-fall ${(Math.max(...ys) - Math.min(...ys)).toFixed(3)} at station ${i}`);
    });
  }
});

test('the promenade meets the top of the route raised strip at the kerb', () => {
  let checked = 0;
  for (const s of model.sites[0].stations) {
    if (s.kind !== 'kerb') continue;
    // Halfway across the strip, where the route's own stone stands.
    const x = s.ix - s.nx * (CURB_WIDTH / 2), z = s.iz - s.nz * (CURB_WIDTH / 2), c = routeCurbs.contact(x, z);
    // At the end of Marina Green, the wider walk continues past the deck polygon.
    if (c < CURB_HEIGHT - 1e-6 || !model.deckAt(x,z)) continue;
    const stone = ground(x, z) + CURB_BASE_LIFT + c;
    assert.ok(Math.abs(surf.deckTop(x, z) - stone) < 0.01, `deck ${surf.deckTop(x, z).toFixed(3)} vs strip ${stone.toFixed(3)} at ${x.toFixed(1)},${z.toFixed(1)}`);
    checked++;
  }
  assert.ok(checked > 250, `strip stations checked ${checked}`);
});

test('the sim road plane is flat under a cab anywhere on a deck', () => {
  let worst = 0;
  for (const site of model.sites) for (const p of deckSamples(site, 2)) {
    if (p.d < RAIL.inset + RAIL.radius + 0.9 || p.d > p.s.width - 1) continue;
    for (const h of [Math.atan2(p.s.tx, -p.s.tz), Math.atan2(p.s.nx, -p.s.nz)]) {
      const fx = Math.sin(h), fz = -Math.cos(h);
      const slope = Math.abs(ground(p.x + fx * 1.33, p.z + fz * 1.33) - ground(p.x - fx * 1.33, p.z - fz * 1.33)) / 2.66;
      worst = Math.max(worst, slope);
    }
  }
  assert.ok(worst < 0.04, `steepest road plane under the cab on a deck: ${worst.toFixed(3)}`);
  // (counted in the survey's 10 m cells; a tile with level streets has sixteen samples in each)
  const cells = graded.undo.reduce((n, [g]) => n + (g.cellSizeM / 10) ** 2, 0);
  assert.ok(cells > 100 && cells < 400, `lattice cells graded ${cells.toFixed(0)}`);
});

test('water meets every wall face; the wall runs from the coping to below the water', () => {
  for (const site of model.sites) site.stations.forEach((s, i) => {
    if (i < 2 || i > site.stations.length - 3) return;
    for (const out of [0.3, 2, 6, 12]) {
      const x = s.x - s.nx * out, z = s.z - s.nz * out;
      if (model.deckAt(x, z)?.landing) continue;
      assert.equal(surf.drawnGround(x, z), WATER_FLOOR, `${site.id} bank above water ${out} m out of station ${i}`);
    }
  });
  assert.ok(WATER_FLOOR < 0 && WALL_FOOT < WATER_FLOOR && BANK_BAND >= 10 * Math.SQRT2);
});

test('lawns stay lawn and streets stay street', () => {
  const lawns = [];
  for (const site of surfacesJson) for (const a of site.areas) if (a.kind === 'meadow') lawns.push(a.ring);
  for (const shape of grassShapes(JSON.parse(read('street-grass.json')))) lawns.push(shape.rings[0]);
  const entrance = entranceTest(LOTS);
  let samples = 0;
  for (const site of model.sites) for (const p of deckSamples(site, 2)) {
    samples++;
    assert.ok(!lawns.some((r) => pointInPolygon(p.x, p.z, r)), `deck on a lawn at ${p.x.toFixed(1)},${p.z.toFixed(1)}`);
    assert.ok(!onStreet(p.x, p.z, -0.4), `deck on a street at ${p.x.toFixed(1)},${p.z.toFixed(1)}`);
  }
  for (const lot of model.lots) {
    const [x0, z0, x1, z1] = lot.bbox;
    for (let x = x0; x <= x1; x += 1.5) for (let z = z0; z <= z1; z += 1.5) {
      if (!pointInPolygon(x, z, lot.ring)) continue;
      samples++;
      assert.ok(!lawns.some((r) => pointInPolygon(x, z, r)), `${lot.id} on a lawn at ${x.toFixed(1)},${z.toFixed(1)}`);
      assert.ok(!onStreet(x, z, -0.4) || entrance(x, z), `${lot.id} on a street at ${x.toFixed(1)},${z.toFixed(1)}`);
    }
  }
  assert.ok(samples > 3000);
});

test('no sim shore wall stands across a deck (no invisible wall before the railing)', () => {
  for (const site of model.sites) for (const s of site.stations) {
    const crosses = segmentCrossesWall(world.walls, s.ix - s.nx * 0.2, s.iz - s.nz * 0.2, s.x + s.nx * 1.0, s.z + s.nz * 1.0);
    assert.ok(!crosses, `${site.id} shore wall across the deck at t=${s.t.toFixed(1)}`);
  }
});

test('lot entrances cut the street curb strip; the rest of the frontage keeps it', () => {
  const markings = JSON.parse(read('street-markings.json'));
  for (const lot of model.lots) for (const e of lot.entrances) {
    const cx = e.ring.reduce((a, p) => a + p[0], 0) / e.ring.length, cz = e.ring.reduce((a, p) => a + p[1], 0) / e.ring.length;
    const nb = createNeighborhoodCurbs(roads, world, { route, markings, onAdd: (c) => c, onRemove() {} });
    nb.prime({ x: cx, z: cz, heading: 0, speed: 0 });
    const strip = nb.contactWith(() => 0);
    let inside = 0;
    const xs = e.ring.map((p) => p[0]), zs = e.ring.map((p) => p[1]);
    for (let x = Math.min(...xs) + 0.3; x < Math.max(...xs); x += 0.4) for (let z = Math.min(...zs) + 0.3; z < Math.max(...zs); z += 0.4) {
      if (!pointInPolygon(x, z, e.ring) || !harborCurbCut(x, z)) continue;
      inside++;
      assert.ok(strip(x, z) < 0.05, `${e.id}: a raised strip at ${x.toFixed(1)},${z.toFixed(1)}`);
    }
    assert.ok(inside > 50, `${e.id} samples ${inside}`);
  }
  // Between the west lot's two entrances Marina Green Dr keeps its raised strip.
  const nb = createNeighborhoodCurbs(roads, world, { route, markings, onAdd: (c) => c, onRemove() {} });
  nb.prime({ x: -4285, z: -1190, heading: 0, speed: 0 });
  const strip = nb.contactWith(() => 0);
  let raised = 0;
  for (let x = -4280; x > -4292; x -= 0.25) if (strip(x, -1190) > 0.1) raised++;
  assert.ok(raised > 4, 'strip kept between the entrances');
});

test('the railing leaves no gap a cab fits through', () => {
  const circles = railingCircles(model), near = circleIndex(circles);
  for (const site of model.sites) {
    const own = circles.filter((c) => c.harbor === site.id);
    for (let t = RAIL.inset; t < site.length - RAIL.inset; t += 0.25) {
      const p = stationAt(site, t), x = p.x + p.nx * RAIL.inset, z = p.z + p.nz * RAIL.inset;
      const gap = Math.min(...near(x, z, 2).filter((c) => c.harbor === site.id).map((c) => Math.hypot(c.x - x, c.z - z) - c.r));
      // The widest opening (a gangway gate) is narrower than the cab (1.8 m wide).
      assert.ok(gap < 0.8, `${site.id} railing gap ${gap.toFixed(2)} at t=${t.toFixed(1)}`);
    }
    assert.ok(own.length > site.length / RAIL.circleSpacing * 0.9);
  }
});

test('the harbor keeps its boats and gangways on the drawn grade', () => {
  const before = planHarbor({ world: base.world, roads: base.roads });
  const after = planHarbor({ world, roads, ground: surf.drawnGround });
  const plain = planHarbor({ world, roads });
  assert.ok(after.boats.length >= before.boats.length, `boats ${after.boats.length} vs ${before.boats.length} before`);
  assert.ok(after.gangways.length >= before.gangways.length, `gangways ${after.gangways.length} vs ${before.gangways.length}`);
  const kept = new Set(after.boats.map((b) => b.id));
  assert.deepEqual(before.boats.filter((b) => !kept.has(b.id)).map((b) => b.id), [], 'boats lost to the grade');
  for (const g of after.gangways) assert.ok(g.slope <= 0.42);
  // No hull or float on a deck or a lot; every gangway lands on a deck at its top.
  for (const b of after.boats) for (const [x, z] of b.corners) assert.ok(!model.deckAt(x, z) && !model.lotAt(x, z), `hull ${b.id} on the grade`);
  for (const g of after.gangways) {
    const [bx, , bz] = g.b;
    const top = model.deckAt(bx, bz) ? surf.deckTop(bx, bz) : surf.drawnGround(bx, bz);
    assert.ok(Math.abs(g.b[1] - (top + 0.03)) < 0.05, `gangway ${g.id} top ${g.b[1].toFixed(2)} vs ${top.toFixed(2)}`);
  }
  // planHarbor's default ground on a graded world (world.harborGrade) is the drawn grade too.
  assert.equal(plain.boats.length, after.boats.length);
  // The wall crossing helper lands a ramp exactly on the coping.
  for (const g of after.gangways) {
    const hit = surf.landing(g.a[0], g.a[2], g.b[0], g.b[2]);
    if (!hit) continue;
    assert.ok(model.deckAt(hit.x + (hit.x - g.a[0]) * 1e-3, hit.z + (hit.z - g.a[2]) * 1e-3), `${g.id} landing not on the deck`);
    assert.ok(!model.deckAt(hit.x - (hit.x - g.a[0]) * 0.02, hit.z - (hit.z - g.a[2]) * 0.02) || model.deckAt(hit.x - (hit.x - g.a[0]) * 0.02, hit.z - (hit.z - g.a[2]) * 0.02).landing, `${g.id} landing overshoots`);
  }
  console.log(`harbor boats ${before.boats.length} -> ${after.boats.length} (sim ground only: ${plain.boats.length}); gangways ${before.gangways.length} -> ${after.gangways.length}`);
});

test('meshes stay inside the budget and are well formed', () => {
  let tris = 0, meshes = 0;
  const check = (g) => {
    meshes++;
    tris += g.triangleCount;
    assert.ok(g.positions.every(Number.isFinite));
    let max = 0; for (const i of g.indices) max = Math.max(max, i);
    assert.ok(max < g.vertexCount);
  };
  for (const site of model.sites) for (const [i0, i1] of siteChunks(site)) check(siteGeometry(site, surf, ground, { i0, i1 }));
  for (const lot of model.lots) { const g = lotGeometry(lot, model, surf, ground); check(g); assert.ok(g.stalls > 20, `${lot.id} stalls ${g.stalls}`); }
  const rail = railingGeometry(model, surf, ground);
  check(rail);
  assert.ok(tris < 60000, `harbor-grade triangles ${tris}`);
  assert.ok(meshes <= 14, `meshes ${meshes}`);
  assert.equal(triangulate([[0, 0], [2, 0], [2, 1], [1, 0.4], [0, 1]]).length, 3);
});

test('the model is deterministic and independent of grading order', () => {
  const again = buildGradeModel({ roads: base.roads, ground: (x, z) => meshGroundHeight(base.world, x, z) });
  assert.deepEqual(again.sites.map((s) => s.stations.map((q) => [q.x, q.z, q.width, q.level])), model.sites.map((s) => s.stations.map((q) => [q.x, q.z, q.width, q.level])));
  const twice = gradeHarborWorld(ungraded().world, roads);
  assert.equal(twice.changed, graded.changed);
  // Ungrading restores the lattice exactly.
  const w = fresh().world, before = originalGround(w);
  const probe = [[-4400, -1150], [-4600, -1112], [-3550, -1200], [-3640, -1268]];
  const graded1 = probe.map(([x, z]) => meshGroundHeight(w, x, z)), orig = probe.map(([x, z]) => before(x, z));
  ungradeHarborWorld(w);
  assert.deepEqual(probe.map(([x, z]) => meshGroundHeight(w, x, z)), orig);
  assert.notDeepEqual(graded1, orig);
});

test('a wall asks only the runs of a curb that it can reach, and its stations are corners of its deck', () => {
  const away = (x, z, [ax, az], [bx, bz]) => {
    const dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
    return Math.hypot(ax + dx * t - x, az + dz * t - z);
  };
  let spared = 0;
  SITES.forEach((site, i) => {
    const { stations, ring } = model.sites[i];
    for (const { points } of site.land.flatMap((land) => (land.kind === 'kerb' ? kerbLines(roads, land.edges, land.side) : [land]))) {
      const runs = runsOf({ kind: 'line', points }, site.maxWidth);
      assert.deepEqual(runs.flatMap((run) => points.slice(run.from, run.to)), points.slice(1), 'each piece once, in its order');
      for (const { box, from, to } of runs) for (const { x, z } of stations) {
        if (x >= box[0] && z >= box[1] && x <= box[2] && z <= box[3]) continue;
        spared += to - from;
        for (let j = from; j < to; j++) if (away(x, z, points[j - 1], points[j]) <= site.maxWidth) assert.fail(`${site.id}: piece ${j} is not asked at ${x}, ${z}`);
      }
    }
    // (the grading of the ground asks such a corner before the whole outline)
    stations.forEach((s, k) => assert.deepEqual(ring[k], [s.x, s.z]));
  });
  assert.ok(spared > 100_000, `${spared} pieces were not asked`);
});

test('the ground is graded some rows at a time, with the same heights as in one go', () => {
  // (the rest of the city comes while one drives: air-perf/steps.mjs)
  let asked = 0, most = 0, all = 0;
  const count = () => { most = Math.max(most, asked); all += asked; asked = 0; };
  const steps = harborGradeSteps(base.world, base.roads, { model: { ...model, project: (x, z) => { asked++; return model.project(x, z); } } });
  let step = steps.next();
  for (; !step.done; step = steps.next()) count();
  count();
  const heights = (w) => w.harborGrade.undo.map(([g, k, before]) => [g.x0, g.z0, k, before, g.heights[k]]);
  try {
    assert.equal(step.value.changed, graded.changed);
    assert.deepEqual(heights(base.world), heights(world));
  } finally { ungradeHarborWorld(base.world); }
  assert.ok(all > 900 && most < all / 3, `${most} of ${all} samples in one step`);
  // the walls and lots too: a pause after each
  const ground0 = (x, z) => meshGroundHeight(base.world, x, z);
  assert.equal([...gradeModelSteps({ roads: base.roads, ground: ground0 })].length, SITES.length + LOTS.length);
});

test('createHarborGrade builds in a scene, wires contact and collision, and sinks the city bank', () => {
  const scene = new T.Scene();
  const hg = createHarborGrade(scene, { world, roads, routeCurbs, streamed: true });
  const info = hg.info();
  assert.equal(info.meshes, 12);
  assert.ok(info.triangles > 20000 && info.triangles < 60000, `triangles ${info.triangles}`);
  assert.equal(info.graded.changed, graded.changed);
  // Contact through the wrapped curb view, and railing circles through the wrapped roadside.
  const curbs = hg.wrapCurbs({ contact: () => 0, stream: {} });
  const p = model.sites[0].stations[200];
  assert.ok(Math.abs(curbs.contact(p.x + p.nx * 5, p.z + p.nz * 5) - CURB_HEIGHT) < 0.04);
  const street = hg.wrapRoadside({ nearby: () => [{ x: 0, z: 0, r: 1 }], update() {} });
  assert.ok(street.nearby({ x: p.x + p.nx * 1.2, z: p.z + p.nz * 1.2 }).length > 3);
  // A city ground mesh across the wall: the bank in front sinks, the far land does not.
  const g = new T.PlaneGeometry(60, 60, 12, 12).rotateX(-Math.PI / 2).translate(p.x, 1.5, p.z);
  const mat = new T.MeshStandardMaterial({ name: 'fc:ground' });
  const tile = new T.Group(); tile.name = 'tile:test'; tile.add(new T.Mesh(g, mat));
  assert.ok(hg.trimCityGround(tile) > 0);
  const pos = tile.children[0].geometry.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i), bank = model.bankAt(x, z);
    if (bank) assert.ok(Math.abs(pos.getY(i) - WATER_FLOOR) < 1e-5);
    if (!bank && !model.deckAt(x, z)) assert.ok(Math.abs(pos.getY(i) - 1.5) < 1e-5);
  }
  assert.equal(hg.trimCityGround(tile), 0, 'a mesh is trimmed once');
  hg.setWeather('fog');
  hg.update({ x: p.x, z: p.z }, 1 / 60);
  hg.dispose();
  assert.equal(scene.children.length, 0);
});
