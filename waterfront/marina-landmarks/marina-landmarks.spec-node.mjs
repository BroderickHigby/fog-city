// node --test waterfront/marina-landmarks/marina-landmarks.spec-node.mjs
// The Marina landmarks on the shipped SF world: every landmark sits on the DataSF footprint it
// replaces, the survey and photo layouts keep off streets and off the harbor's floats, the lot's
// stalls fit the lot, the piers meet the land at one deck level, and the API builds, culls, reports,
// hides the replaced buildings and disposes within its budget.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as T from 'three';
import { prepareWorld } from '../world.mjs';
import { meshGroundHeight, groundWater } from '../../src/sim/world.ts';
import { blockedProseReason } from '../../src/content/blocklist.ts';
import { planHarbor, rectCorners, quadsOverlap } from '../harbor/plan.mjs';
import { SURVEY } from './survey.mjs';
import {
  PIER_SHEDS, STOREHOUSES, STOREHOUSE_BRIDGES, BUILDING_A, GROCERY, GROCERY_FRAME, GROCERY_LOT, CLUBHOUSE, FIELDHOUSE,
  DIAMONDS, FITNESS_COURT, EAST_WALL, GANGWAY_MATCH_M,
} from './sites.mjs';
import { pointInRing } from './geometry.js';
import { lotStalls, vaultHeight } from './grocery.js';
import { SHORE_HINGE, FLOAT_LANDING, FUEL_FLOAT } from './fuel-dock.js';
import { rectFrame } from './parts.js';
import { pierDeckTop } from './fort-mason-yard.mjs';
import { wallRuns, missingGangways, deckDistance } from './harbor-additions.js';
import { createMarinaLandmarks, REPLACED_BUILDINGS, BUDGET, parkedCars, SITES } from './index.js';
import { lotTier } from './cars.js';
import { streetGapFn, clearOfStreets } from './streets.mjs';

const read = (f) => fs.readFileSync(new URL('../../public/tiles/sf/' + f, import.meta.url));
const { world, roads } = prepareWorld(read('world.colliders.bin'), JSON.parse(read('roads.json')), JSON.parse(read('boundary.json')));
const ground = (x, z) => meshGroundHeight(world, x, z);
const plan = planHarbor({ world, roads });
const buildings = new Map(world.tiles.flatMap((t) => (t.buildings ?? []).map((b) => [b.id, b])));

const streetGap = streetGapFn(roads);
const near = (a, b, tol) => Math.hypot(a[0] - b[0], a[1] - b[1]) <= tol;

test('every replaced building is a record in the shipped world', () => {
  for (const id of REPLACED_BUILDINGS) assert.ok(buildings.has(id), `missing ${id}`);
  assert.equal(new Set(REPLACED_BUILDINGS).size, REPLACED_BUILDINGS.length);
});

test('each landmark stands on the DataSF footprint it replaces', () => {
  const has = (id, p, tol = 0.05) => assert.ok(buildings.get(id).footprint.some((q) => near(p, q, tol)), `${id}: ${p} is not a footprint vertex`);
  for (const p of PIER_SHEDS) for (const k of ['nw', 'ne', 'se', 'sw']) has(p.replaces[0], p[k]);
  const pairs = ['201006.0000714', '201006.0000714', '201006.0000716', '201006.0000716'];
  STOREHOUSES.forEach((s, i) => { for (const k of ['nw', 'ne', 'se', 'sw']) has(pairs[i], s[k]); });
  STOREHOUSE_BRIDGES.forEach((b, i) => b.ring.forEach((p) => has(i ? '201006.0000716' : '201006.0000714', p)));
  for (const k of ['nw', 'ne', 'se', 'sw']) if (k !== 'nw') has(BUILDING_A.replaces[0], BUILDING_A[k]);
  for (const p of GROCERY.footprint) has(GROCERY.replaces[0], p);
  for (const p of CLUBHOUSE.footprint) has(CLUBHOUSE.replaces[0], p);
  for (const p of FIELDHOUSE.footprint) has(FIELDHOUSE.replaces[0], p);
  // North really is north: every "nw"/"ne" corner lies north (more negative z) of its "sw"/"se".
  for (const r of [...PIER_SHEDS, ...STOREHOUSES, BUILDING_A]) {
    assert.ok(r.nw[1] < r.sw[1] && r.ne[1] < r.se[1], `${r.id} corners are labelled upside down`);
    assert.ok(r.nw[0] < r.ne[0] && r.sw[0] < r.se[0], `${r.id} corners are labelled mirrored`);
  }
});

test('the survey extract is the PDDL source, intact and inside its parks', () => {
  assert.match(SURVEY.sha256, /^[0-9a-f]{64}$/);
  assert.ok(SURVEY.areas.length >= 70);
  for (const a of SURVEY.areas) {
    for (const poly of a.polygons) for (const ring of poly) assert.ok(ring.length >= 3 && ring.every(([x, z]) => Number.isFinite(x) && Number.isFinite(z)), a.id);
    const [x, z] = a.polygons[0][0][0];
    if (a.property === 'moscone') assert.ok(x > -3630 && x < -3315 && z > -850 && z < -620, `${a.id} ${a.name} outside the Moscone block`);
    else assert.ok(x > -4500 && x < -3390 && z > -1420 && z < -1120, `${a.id} ${a.name} outside the Marina`);
  }
  const court = SURVEY.areas.find((a) => a.type === 'Adult Fitness Area' && a.name === 'Fitness Area' && near(a.polygons[0][0][0], FITNESS_COURT.corners[0], 0.01));
  assert.ok(court, 'the fitness court corners are the survey polygon');
  for (const d of DIAMONDS) assert.ok(SURVEY.areas.some((a) => a.name === d.field), d.field);
});

test('the store frame round-trips and the barrel rises from the eaves to the crown', () => {
  for (const [s, t] of [[0, 0], [81.1, -38.8], [-19, 36.2], [112.3, -54]]) {
    const [x, z] = GROCERY_FRAME.at(s, t), [s2, t2] = GROCERY_FRAME.local(x, z);
    assert.ok(Math.abs(s - s2) < 1e-9 && Math.abs(t - t2) < 1e-9);
  }
  // The frame's +t points north (toward Marina Blvd).
  assert.ok(GROCERY_FRAME.n[1] < -0.98);
  assert.equal(vaultHeight(GROCERY.vault.s0), GROCERY.vault.eave);
  assert.ok(Math.abs(vaultHeight((GROCERY.vault.s0 + GROCERY.vault.s1) / 2) - GROCERY.vault.crown) < 1e-9);
});

test('parking stalls fit the lot: inside it, off the store and the streets, never overlapping', () => {
  const { stalls, lines } = lotStalls();
  assert.ok(stalls.length >= 140 && stalls.length <= 230, `stalls ${stalls.length}`);
  assert.ok(lines.length >= stalls.length);
  const paved = GROCERY_LOT.paved.map(([s, t]) => GROCERY_FRAME.at(s, t));
  for (const s of stalls) {
    for (const [x, z] of s.corners) {
      assert.ok(pointInRing(x, z, paved), `${s.row} stall leaves the lot`);
      assert.ok(!pointInRing(x, z, GROCERY.footprint), `${s.row} stall inside the store`);
      assert.ok(streetGap(x, z) > 2.2, `${s.row} stall on a street (${streetGap(x, z).toFixed(1)} m)`);
    }
  }
  for (let i = 0; i < stalls.length; i++) for (let j = i + 1; j < stalls.length; j++) {
    if (Math.hypot(stalls[i].x - stalls[j].x, stalls[i].z - stalls[j].z) > 8) continue;
    assert.ok(!quadsOverlap(stalls[i].corners, stalls[j].corners, -0.05), `stalls ${i} and ${j} overlap`);
  }
  // The paved lot stays behind the sidewalks of all four streets.
  for (const [x, z] of paved) assert.ok(streetGap(x, z) > 2.2, `lot corner on a street`);
  const cars = parkedCars(stalls, GROCERY_LOT.occupancy);
  assert.deepEqual(cars, parkedCars(stalls, GROCERY_LOT.occupancy));
  assert.ok(cars.length > stalls.length * 0.3 && cars.length < stalls.length * 0.55, `cars ${cars.length}`);
});

test('park and fitness surfaces keep off the streets', () => {
  const checked = SURVEY.areas.filter((a) => a.property === 'moscone' && a.type !== 'Path' || a.type === 'Adult Fitness Area');
  for (const a of checked) for (const poly of a.polygons) {
    // The older fitness pad is pulled in off Marina Green Dr at build time, or left out when the
    // drawn street crosses it (clearOfStreets returns null; the build reports it).
    const pad = a.type === 'Adult Fitness Area' && a.name === 'Fitness Area' && !near(poly[0][0], FITNESS_COURT.corners[0], 1);
    const ring = pad ? clearOfStreets(poly[0], streetGap) : poly[0];
    if (!ring) continue;
    for (const [x, z] of ring) assert.ok(streetGap(x, z) > 0.5, `${a.name ?? a.type} reaches a street at ${x},${z}`);
  }
  for (const [x, z] of FITNESS_COURT.corners) assert.ok(!groundWater(world, x, z));
});

test('the piers share one deck level with the Lower Fort Mason lot and float over drawn water', () => {
  const top = pierDeckTop(ground);
  assert.ok(top > 4.5 && top < 6, `deck ${top}`);
  for (const p of PIER_SHEDS) {
    const mid = [(p.nw[0] + p.ne[0]) / 2 * 0.5 + (p.sw[0] + p.se[0]) / 2 * 0.5, (p.nw[1] + p.ne[1]) / 2 * 0.5 + (p.sw[1] + p.se[1]) / 2 * 0.5];
    // The drawn ground under each shed stays below the deck's underside (Pier 1's elevation data
    // shows the pier itself as a 2.2 m strip; the deck still clears it).
    assert.ok(ground(...mid) < top - 1.0, `${p.id}: the drawn ground ${ground(...mid).toFixed(2)} reaches the deck`);
    // No harbor float or boat under a pier deck.
    const deck = [p.nw, p.ne, p.se, p.sw];
    for (const b of plan.boats) assert.ok(!quadsOverlap(deck, b.corners, 0), `${p.id} over boat ${b.id}`);
  }
});

test('harbor additions sit on drawn water, clear of the harbor floats, and duplicate nothing', () => {
  const runs = wallRuns(ground, plan.decks);
  assert.ok(runs.length >= 2);
  const total = runs.reduce((m, r) => m + r.points.length, 0);
  assert.ok(total > 100, `wall samples ${total}`);
  for (const r of runs) for (const [x, z] of r.points) {
    assert.ok(ground(x, z) <= 0.35, `wall on land at ${x},${z}`);
    assert.ok(deckDistance(plan.decks, x, z) > 0.6, `wall against a float at ${x},${z}`);
    for (const b of plan.boats) if (Math.hypot(b.x - x, b.z - z) < 12) assert.ok(!pointInRing(x, z, b.corners), `wall through boat ${b.id}`);
  }
  assert.ok(EAST_WALL.legs.every((l) => l.points.length >= 2));
  const extra = missingGangways(ground, plan);
  for (const g of extra) {
    assert.ok(deckDistance(plan.decks, ...g.float) <= 3.5, `${g.name} float end`);
    assert.ok(g.shoreY >= 0.8, `${g.name} shore end`);
    for (const p of plan.gangways) assert.ok(Math.hypot((p.a[0] + p.b[0]) / 2 - (g.float[0] + g.shore[0]) / 2, (p.a[2] + p.b[2]) / 2 - (g.float[1] + g.shore[1]) / 2) >= GANGWAY_MATCH_M, `${g.name} duplicates ${p.id}`);
  }
  // Every survey gangway is either drawn by the harbor, added here, or reported with a reason.
  const gangways = SURVEY.areas.filter((a) => a.type === 'Ramp' && a.subtype === 'Gangway');
  assert.equal(extra.length + extra.skipped.length, gangways.length);
  for (const s of extra.skipped) assert.ok(s.reason.length > 5);
});

test('the fuel gangway joins the dry apron to a single surveyed float with water under the span and beside Building A', () => {
  const detailed = planHarbor({ world, roads, surveyedFuelDock: true });
  assert.ok(plan.decks.some(deck => deck.dock === 'E-8'));
  assert.ok(detailed.decks.every(deck => deck.dock !== 'E-8'));
  assert.ok(pointInRing(...FLOAT_LANDING, FUEL_FLOAT));
  assert.ok(ground(...SHORE_HINGE) > 1.32);
  assert.ok(!groundWater(world, SHORE_HINGE[0], SHORE_HINGE[1] + 3));
  const length = Math.hypot(SHORE_HINGE[0] - FLOAT_LANDING[0], SHORE_HINGE[1] - FLOAT_LANDING[1]);
  assert.ok(length > 20 && length < 23);
  for (let i = 2; i <= 10; i++) {
    const p = SHORE_HINGE.map((v,k) => v + (FLOAT_LANDING[k] - v) * i / 10);
    assert.ok(ground(...p) < -.7 && groundWater(world,...p));
    assert.ok(streetGap(...p) > 1);
  }
  const frame = rectFrame(BUILDING_A);
  for(let along = 10; along < frame.L - 2; along += 2) {
    assert.ok(ground(...frame.at(-4.1,along)) < -.25, 'water meets the west quay at ' + along);
  }
});

test('createMarinaLandmarks builds every site, hides what it replaces, culls, reports and disposes', async () => {
  const scene = new T.Scene();
  const hidden = [];
  let records = [];
  const marina = createMarinaLandmarks(scene, { world, roads, harborPlan: plan, cars: false, hideBuildings: (ids, r) => { hidden.push(...ids); records = r; } });
  await marina.ready;
  assert.deepEqual([...hidden].sort(), [...REPLACED_BUILDINGS].sort());
  assert.deepEqual(records.map((r) => r.id).sort(), [...REPLACED_BUILDINGS].sort());
  for (const r of records) assert.ok(r.footprint.length >= 3 && r.topY > r.baseY);
  assert.deepEqual(Object.keys(marina.sites).sort(), ['aquatic-park', 'east-beach', 'fitness', 'fort-mason', 'green-restrooms', 'grocery', 'harbor', 'moscone', 'municipal-pier', 'yacht-clubs']);
  marina.update({ x: -3352, z: -905 });
  const info = marina.info();
  // 33: the Scott Street pier deck has its own timber material (scott-pier.js, deck-surfaces).
  // +12: the yacht clubs and the Marina Green restrooms in range (shore.js; East Beach is past its 1.3 km).
  assert.ok(info.draws <= 45, `draws ${info.draws}`);
  assert.ok(info.triangles < 160000, `triangles ${info.triangles}`);
  for (const [id, s] of Object.entries(info.sites)) assert.ok(s.triangles > 500, `${id} has ${s.triangles} triangles`);
  assert.equal(info.report.harbor.office.id,'201006.0153126');
  assert.equal(info.report.harbor.office.storeys,1);
  assert.ok(Math.abs(info.report.harbor.office.cupola-18*.3048)<.03,'18-foot office with a cupola');
  assert.equal(info.report.moscone.diamonds.length, 4);
  assert.match(info.report.fitness.oldPad, /^(drawn|skipped: .+)$/);
  assert.ok(info.report.moscone.courts >= 12);
  assert.ok(info.report['fort-mason'].piers.every((p) => p.deckTop === info.report['fort-mason'].piers[0].deckTop));
  assert.deepEqual(info.report['fort-mason'].upper.map(({name})=>name), ['Building 201','Fort Mason Chapel','General’s Residence']);
  assert.ok(info.report['fort-mason'].upper.every(({floor})=>floor>24 && floor<33));
  // Every vertex is finite and every mesh is non-empty.
  scene.traverse((o) => {
    if (!o.isMesh || o.isInstancedMesh) return;
    const a = o.geometry.attributes.position.array;
    assert.ok(a.length > 0 && a.every(Number.isFinite), o.name);
  });
  // Far from every site only nothing draws; at Fort Mason the detail draws.
  marina.update({ x: 4000, z: 4000 });
  assert.equal(marina.info().draws, 0);
  marina.update({ x: -3300, z: -1300 });
  assert.ok(marina.sites['fort-mason'].detail.visible);
  assert.ok(!marina.sites.moscone.detail.visible || BUDGET.near > 600);
  marina.setWeather('clear');
  assert.equal(marina.info().glow, 0);
  marina.setWeather('dusk');
  assert.ok(marina.info().glow > 0);
  assert.ok(marina.signSlot && marina.signSlot.width > 10);
  assert.ok(marina.lotTrees.length >= 6 && marina.lotTrees.every((r) => r.length === 5 && r[0] >= 800100000 && r[4] > 5));
  marina.dispose();
  assert.equal(scene.getObjectByName('waterfront-marina-landmarks'), undefined);
});

test('parked cars use the vehicle models as two instanced meshes per model', async () => {
  const scene = new T.Scene();
  const load = async () => {
    const root = new T.Group();
    const body = new T.Mesh(new T.BoxGeometry(1.8, 1.2, 4.4), new T.MeshStandardMaterial({ name: 'paint' }));
    body.position.y = 0.75;
    const glass = new T.Mesh(new T.BoxGeometry(1.6, 0.5, 2), new T.MeshStandardMaterial({ name: 'glass.000', color: 0x223344 }));
    glass.position.y = 1.5;
    root.add(body, glass);
    return root;
  };
  const marina = createMarinaLandmarks(scene, { world, roads, harborPlan: plan, sites: ['grocery'], loadVehicle: load });
  await marina.ready;
  const info = marina.info();
  assert.ok(info.cars.placed > 50 && info.cars.placed === info.cars.wanted, JSON.stringify(info.cars));
  const meshes = [];
  scene.traverse((o) => { if (o.isInstancedMesh) meshes.push(o); });
  const models = new Set(parkedCars(lotStalls().stalls, GROCERY_LOT.occupancy).map((c) => c.model));
  assert.equal(meshes.length, models.size * 2);
  // Wheels on the lot: the lowest point of every car is at the drawn ground (+6 cm).
  const m = new T.Matrix4(), v = new T.Vector3();
  for (const mesh of meshes.filter((x) => x.name.endsWith(':paint'))) {
    for (let i = 0; i < mesh.count; i++) {
      mesh.getMatrixAt(i, m);
      v.setFromMatrixPosition(m);
      assert.ok(Math.abs(v.y - (ground(v.x, v.z) + 0.06)) < 0.4, `car ${i} at ${v.y.toFixed(2)}`);
    }
  }
  marina.dispose();
});

test('lot cars past the fleet far edge draw from the far tier; near the lot from the full model', async () => {
  const scene = new T.Scene();
  const box = (name, w, h, l, y, color = 0xffffff) => { const m = new T.Mesh(new T.BoxGeometry(w, h, l), new T.MeshStandardMaterial({ name, color })); m.position.y = y; return m; };
  const load = async () => { const root = new T.Group(); root.add(box('paint', 1.8, 1.2, 4.4, 0.75), box('glass.000', 1.6, 0.5, 2, 1.5, 0x223344)); return root; };
  const loadFar = async () => { const root = new T.Group(); root.add(box('paint', 1.8, 1.6, 4.4, 0.8)); return root; };
  const marina = createMarinaLandmarks(scene, { world, roads, harborPlan: plan, sites: ['grocery'], loadVehicle: load, loadVehicleFar: loadFar });
  await marina.ready;
  const meshes = [];
  scene.traverse((o) => { if (o.isInstancedMesh) meshes.push(o); });
  const models = new Set(parkedCars(lotStalls().stalls, GROCERY_LOT.occupancy).map((c) => c.model));
  assert.equal(meshes.length, models.size * 3);
  const count = (suffix) => meshes.filter((m) => m.name.endsWith(suffix)).reduce((s, m) => s + (m.visible ? m.count : 0), 0);
  const placed = marina.info().cars.placed;
  // From 200 m off the lot's edge every car is far; from the lot's middle none is.
  marina.update({ x: SITES.grocery.centre[0] + 95 + 200, z: SITES.grocery.centre[1] });
  assert.equal(count(':far'), placed);
  assert.equal(count(':paint'), 0);
  marina.update({ x: SITES.grocery.centre[0], z: SITES.grocery.centre[1] });
  assert.equal(count(':paint'), placed);
  assert.equal(count(':rest'), placed);
  assert.equal(count(':far'), 0);
  assert.ok(lotTier(100, false) && !lotTier(80, true) && lotTier(88, true) && !lotTier(93, false));
  marina.dispose();
});

test('the module names no real brand, uses no randomness and carries no unfinished markers', () => {
  const dir = new URL('.', import.meta.url);
  for (const f of fs.readdirSync(dir).filter((n) => /\.(m?js)$/.test(n) && !n.endsWith('.spec-node.mjs'))) {
    const text = fs.readFileSync(new URL(f, dir), 'utf8');
    for (const s of text.match(/'[^'\n]{3,}'|`[^`\n]{3,}`|"[^"\n]{3,}"/g) ?? []) {
      assert.equal(blockedProseReason(s), null, `${f}: ${s}`);
    }
    assert.ok(!/Math\.random/.test(text), `${f} uses Math.random`);
    assert.ok(!/\b(TODO|FIXME|XXX|HACK)\b/.test(text), `${f} has an unfinished marker`);
  }
});
