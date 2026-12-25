// Marina Boulevard pass 3 (marina-blvd-3): median blocks, lane paint, front gardens, kites, parked-car rules.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import * as T from 'three';
import { MEDIAN, medianBlocks, lanePaint, medianPlants } from './median.mjs';
import { KITES, kitePose, lawnPoint, WIND } from './kites.mjs';
import { planGarden } from './gardens.mjs';
import { MARINA_CAR_ZONE } from './car-zone.mjs';
import { REAL_CAR_ZONES, REAL_CAR_MAX, REAL_CAR_RANGE_M, realCarZone } from '../street-life/real-cars.js';
import { medianEdges, planKerb } from '../street-life/plan.mjs';
import { restoreMarinaHouseTiles } from '../marina-houses/parcels.mjs';
import { createMarinaHouses } from '../marina-houses/index.js';
import { BOULEVARD } from '../marina-houses/boulevard-options.mjs';
import { SHRUB_KINDS } from '../landscape/shrub-kit.js';

const roads = JSON.parse(readFileSync(new URL('../../public/tiles/sf/roads.json', import.meta.url)));
const alignment = JSON.parse(readFileSync(new URL('./alignment.json', import.meta.url)));

test('alignment.json is what make-alignment.mjs writes from roads.json today', () => {
  const marina = roads.edges.filter((e) => e.name === 'Marina Blvd' && e.oneway && e.points.length >= 4);
  for (const block of alignment.blocks) {
    const [eastId, westId] = block.id.split('+'), east = marina.find((e) => e.id === eastId), west = marina.find((e) => e.id === westId);
    assert.ok(east && west && east.a === west.b && east.b === west.a, block.id);
    assert.deepEqual(block.south[0], east.points[1].map((v) => Math.round(v * 100) / 100));
    assert.equal(block.widthM, east.widthM);
  }
  assert.equal(alignment.blocks.length, 6);
});

test('only blocks with a bare strip between the carriageways carry an island; every block gets its paint', () => {
  const blocks = medianBlocks();
  const islands = blocks.filter((b) => b.island);
  assert.equal(islands.length, 2);
  for (const b of blocks) {
    assert.ok(Math.abs(Math.hypot(...b.along) - 1) < 1e-9 && Math.abs(b.along[0] * b.across[0] + b.along[1] * b.across[1]) < 1e-9);
    assert.ok(b.across[1] < 0, 'across points toward the Green (north is -z)');
    assert.ok(b.island === (b.free >= MEDIAN.minFree));
    const paint = lanePaint(b), yellow = paint.filter((s) => s.color === 'yellow');
    assert.equal(yellow.length, 2);
    // Paint stays on the asphalt: inside the outer kerbs, and outside the island where there is one.
    const kerb = b.spacing / 2 + b.widthM / 2;
    for (const s of paint) {
      assert.ok(Math.abs(s.t) + s.half < kerb - .8, b.id);
      if (b.island) assert.ok(Math.abs(s.t) - s.half > MEDIAN.width / 2 + .2, b.id);
    }
    assert.equal(medianPlants(b, 0).length > 0, b.island);
  }
  for (const b of islands) {
    assert.ok(MEDIAN.width + .5 < b.free, 'the island leaves a gutter on both sides');
    for (const plant of medianPlants(b, 1)) {
      assert.ok(SHRUB_KINDS.includes(plant.kind));
      assert.ok(plant.s > MEDIAN.setback && plant.s < b.length - MEDIAN.setback && Math.abs(plant.t) < MEDIAN.width / 2 - .3);
    }
  }
});

test('nobody parks along the median of Marina Boulevard; the house and Green kerbs keep their cars', () => {
  const divided = medianEdges(roads);
  // (every divided street of the city has a median nobody parks along; Marina Boulevard's twelve carriageways among them)
  assert.ok(roads.edges.filter((e) => divided.has(e.id) && e.name === 'Marina Blvd').length >= 12);
  assert.ok(roads.edges.some((e) => divided.has(e.id) && e.name === 'The Embarcadero'));
  const degree = new Map();
  for (const e of roads.edges) for (const n of [e.a, e.b]) degree.set(n, (degree.get(n) ?? 0) + 1);
  const { cars } = planKerb([-4300, -1300, -3800, -1100], { roads, rules: new Map(), degree, ground: () => 3, buildings: [], cameras: [], packed: true });
  const block = medianBlocks().find((b) => b.id.startsWith('c8704101'));
  let onBlock = 0;
  for (const car of cars) {
    const dx = car.x - block.origin[0], dz = car.z - block.origin[1], s = dx * block.along[0] + dz * block.along[1], t = dx * block.across[0] + dz * block.across[1];
    if (s < 5 || s > block.length - 5 || Math.abs(t) > block.spacing / 2 + block.widthM / 2) continue;
    onBlock++;
    assert.ok(Math.abs(t) > block.spacing / 2 + 1.5, 'a car stands at the median: ' + car.id);
  }
  assert.ok(onBlock >= 20, String(onBlock));
});

test('the real-car zone covers the boulevard and the Green, and nothing else changes', () => {
  assert.ok(REAL_CAR_ZONES.includes(MARINA_CAR_ZONE));
  assert.equal(realCarZone(-3882, -1213), MARINA_CAR_ZONE);
  assert.equal(realCarZone(-3990, -1245), MARINA_CAR_ZONE);
  assert.equal(realCarZone(0, 0), null);
  assert.equal(realCarZone(-3600, 2080), null);
  assert.ok(MARINA_CAR_ZONE.range > REAL_CAR_RANGE_M && MARINA_CAR_ZONE.max > REAL_CAR_MAX && MARINA_CAR_ZONE.max <= 32);
});

test('kites fly over the lawn, downwind of their stakes, clear of the houses', () => {
  assert.ok(KITES.length >= 8);
  assert.ok(Math.abs(Math.hypot(...WIND) - 1) < .01);
  KITES.forEach((kite, i) => {
    const south = lawnPoint(kite.x, 0), north = lawnPoint(kite.x, 1), anchor = lawnPoint(kite.x, kite.across);
    assert.ok(north[1] < south[1] && anchor[1] < south[1] && anchor[1] > north[1]);
    for (const t of [0, 3.7, 11, 29, 61]) {
      const pose = kitePose(kite, i, t);
      assert.ok(pose.y > 14 && pose.y < 90, kite.kind + ' height ' + pose.y);
      assert.ok(pose.x > anchor[0], 'downwind is east');
      assert.ok(Math.abs(Math.hypot(pose.x - anchor[0], pose.y, pose.z - anchor[1]) - kite.line) < kite.line * .2);
      // North of the boulevard's house fronts by 25 m or more.
      assert.ok(pose.z < south[1] + 12, kite.kind + ' ' + i + ' over the road');
    }
  });
});

test('every kit house on the boulevard gets a front garden, planted from the shrub and tree kits', () => {
  const directory = new URL('../../public/tiles/sf/', import.meta.url);
  const tiles = restoreMarinaHouseTiles(readdirSync(directory).filter((file) => /^t-(7|8|9|10)_-[23]\.collider\.json$/.test(file))
    .map((file) => JSON.parse(readFileSync(new URL(file, directory)))));
  assert.equal(BOULEVARD.planting, true);
  // The lots carry their gardens after the houses are built (model.js garden()).
  const lots = [];
  const scene = new T.Scene(), houses = createMarinaHouses(scene, { tiles }, { onLot: (lot) => lots.push(lot) });
  assert.ok(lots.length >= 95);
  const withGarden = lots.filter((lot) => lot.garden);
  assert.ok(withGarden.length >= 80 && withGarden.filter((lot) => lot.garden.spans.length + lot.garden.nooks.length).length >= 75, String(withGarden.length));
  let plants = 0, hedges = 0, trees = 0;
  for (const lot of withGarden) {
    for (const [a, b] of lot.garden.spans) assert.ok(a >= 0 && b <= lot.garden.width + 1e-6 && b - a >= 1);
    for (const [a, b] of lot.garden.nooks) assert.ok(b - a >= .5 && b - a < 1);
    for (const plant of planGarden(lot)) {
      plants++;
      if (plant.kind === 'hedge-boxwood-1m') hedges++;
      if (plant.kit === 'tree') trees++; else assert.ok(SHRUB_KINDS.includes(plant.kind), plant.kind);
      // In front of the wall, inside the bed: 0 to depth metres out along the lot's street normal.
      const out = (plant.x - lot.x) * lot.nx + (plant.z - lot.z) * lot.nz;
      assert.ok(out > .2 && out < lot.garden.depth + .5, lot.address + ' ' + plant.kind + ' ' + out);
    }
  }
  assert.ok(plants > 250 && hedges > 90 && trees > 20 && plants < 1400, [plants, hedges, trees].join(' '));
  houses.dispose();
});
