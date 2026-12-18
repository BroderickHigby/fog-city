// node --test waterfront/marine-drive/marine-drive.spec-node.mjs
// Marine Drive, Torpedo Wharf to Fort Point: the graded road bench in the sim and the drawn
// tiles, the hillside trees and the Golden Gate Bridge tower faces, on the shipped SF files.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from 'three';
import { decodeColliderPack } from '../../src/sim/pack.ts';
import { buildWorld, heightOnField, meshGroundHeight } from '../../src/sim/world.ts';
import { replaceLandmarkWorld } from '../../src/io/landmark-world.ts';
import { makeRoute } from '../route.mjs';
import { makeCurbs } from '../curbs.mjs';
import { spawnCab, advanceCab, tourInput, DT } from '../journey.mjs';
import { stepCurb, wheelSupports, restingSuspension } from '../suspension.mjs';
import { DATASF_LINES, MARINE_LINE, LONG_LINE, arcLengths, pointAt, project, whittaker, limitGrade } from './corridor.mjs';
import { gradeField, TILES, FINE_M, KEPT_FOOTPRINTS, SECTION, polygonDistance } from './field.mjs';
import { correctMarineDriveTiles, correctMarineDriveCollider, gradedSource, gradeUnder, MARINE_DRIVE_TREES } from './index.mjs';
import { correctMarineDriveGltf, correctMarineDriveLandmark, regradeGround, syncBridgeAir, bridgeFog, paintReady } from './render.js';
import { makeProfiles, PROFILE_METHOD } from './make-profile.mjs';
import baked from './profile.json' with { type: 'json' };
import dem from './dem-centerline.json' with { type: 'json' };

const dir = new URL('../../public/tiles/sf/', import.meta.url);
const read = (f) => fs.readFileSync(new URL(f, dir));
const json = (f) => JSON.parse(read(f));
const roads = json('roads.json');
const shippedTiles = replaceLandmarkWorld(decodeColliderPack(read('world.colliders.bin')).tiles, 'sf').tiles;
const gradedTiles = correctMarineDriveTiles(shippedTiles);
const shipped = buildWorld(shippedTiles, null, json('boundary.json'));
const graded = buildWorld(gradedTiles, null, json('boundary.json'));
const ground = (w) => (x, z) => meshGroundHeight(w, x, z);

/** Largest 1 m grade and 8 m cross slope along a line between two arc lengths. */
function slopes(w, line, from, to) {
  const cum = arcLengths(line), y = ground(w);
  let grade = 0, cross = 0, prev = null;
  for (let s = from; s <= Math.min(to, cum.at(-1)); s += 1) {
    const p = pointAt(line, cum, s), h = y(p.x, p.z);
    if (prev !== null) grade = Math.max(grade, Math.abs(h - prev));
    prev = h;
    cross = Math.max(cross, Math.abs(y(p.x + p.dz * 4, p.z - p.dx * 4) - y(p.x - p.dz * 4, p.z + p.dx * 4)) / 8);
  }
  return { grade, cross };
}

// ------------------------------------------------------------------ sources
test('the street lines are the DataSF records the grade was checked against', () => {
  for (const [id, want] of Object.entries(DATASF_LINES)) {
    const e = roads.edges.find((r) => r.id === id);
    assert(e, `${id} missing from roads.json`);
    assert.equal(e.a, want.a); assert.equal(e.b, want.b); assert.equal(e.widthM, want.widthM);
    assert.deepEqual(e.points, want.points, `${id} changed: re-check the grade before shipping a refreshed street file`);
  }
});

test('the kept footprints are the buildings the colliders carry', () => {
  const all = new Map(shippedTiles.flatMap((t) => t.buildings).map((b) => [b.id, b]));
  for (const [id, ring] of Object.entries(KEPT_FOOTPRINTS)) {
    const b = all.get(id);
    assert(b, `${id} is not in the colliders`);
    assert.equal(b.footprint.length, ring.length);
    b.footprint.forEach((p, i) => assert(Math.hypot(p[0] - ring[i][0], p[1] - ring[i][1]) < 0.01, `${id} vertex ${i}`));
  }
});

test('profile.json is the smoothed 3DEP centre line, reproducible from its inputs', () => {
  const { marine, long } = makeProfiles(dem, ground(shipped));
  assert.equal(marine.length, baked.marine.length);
  marine.forEach((v, i) => assert(Math.abs(v - baked.marine[i]) < 0.0011, `marine ${i}`));
  long.forEach((v, i) => assert(Math.abs(v - baked.long[i]) < 0.0011, `long ${i}`));
  // The DEM centre line is a real road: within 0.35 m of the profile everywhere but the faded ends.
  const end = Math.round(PROFILE_METHOD.marine.endBlendM / PROFILE_METHOD.stepM);
  for (let i = end; i < dem.marine.length - end; i++) assert(Math.abs(dem.marine[i] - baked.marine[i]) < 0.35, `station ${i}: DEM ${dem.marine[i]} vs ${baked.marine[i]}`);
});

test('the smoother and the grade cap keep pins and limits', () => {
  const y = [0, 1, 0, 1, 0, 1, 0, 1, 0, 1], w = y.map((_, i) => (i === 0 || i === 9 ? 1e7 : 1));
  const s = whittaker(y, w, 100);
  assert(Math.abs(s[0]) < 1e-4 && Math.abs(s[9] - 1) < 1e-4);
  assert(Math.max(...s.slice(1).map((v, i) => Math.abs(v - s[i]))) < 0.3);
  const capped = limitGrade([0, 0, 3, 0, 0], 1, 0.5);
  assert(Math.max(...capped.slice(1).map((v, i) => Math.abs(v - capped[i]))) <= 0.5 + 1e-9);
});

// ------------------------------------------------------------------ the graded ground
test('Marine Dr was a sawtooth on the shipped ground and is a gentle bench on the graded one', () => {
  const before = slopes(shipped, MARINE_LINE, 0, 900), after = slopes(graded, MARINE_LINE, 0, 900);
  assert(before.grade > 0.15 && before.cross > 0.4, JSON.stringify(before));
  assert(after.grade < 0.025, `grade ${after.grade}`);
  // Up to 2.3 % only beside the Coast Guard sheds, whose ground is kept (metres 265 to 284).
  assert(after.cross < 0.03, `cross slope ${after.cross}`);
  assert(slopes(graded, MARINE_LINE, 300, 900).cross < 0.015);
});

test('Long Ave climbs the bluff at its real grade and lies flat across', () => {
  const L = arcLengths(LONG_LINE).at(-1);
  const before = slopes(shipped, LONG_LINE, 0, L - 25), after = slopes(graded, LONG_LINE, 0, L - 25);
  assert(before.grade > 0.2 && before.cross > 0.3, JSON.stringify(before));
  assert(after.grade < 0.11, `grade ${after.grade}`);
  assert(after.cross < 0.06, `cross slope ${after.cross}`);
});

test('the bluff still rises on the left: past the toe the shipped ground is kept', () => {
  const cum = arcLengths(MARINE_LINE), y0 = ground(shipped), y1 = ground(graded);
  let rising = 0;
  for (let s = 330; s < 820; s += 5) {
    const p = pointAt(MARINE_LINE, cum, s), road = y1(p.x, p.z);
    const toe = SECTION.marine.half + SECTION.marine.left.flat + SECTION.marine.left.ease + FINE_M * Math.SQRT2 + 0.1;
    const lx = p.x + p.dz * toe, lz = p.z - p.dx * toe;
    assert(Math.abs(y1(lx, lz) - y0(lx, lz)) < 1e-6, `metre ${s}: the bluff past the toe moved`);
    if (y1(lx, lz) > road + 2) rising++;
  }
  assert(rising > 60, `the bluff rises 2 m above the road at ${rising} of 98 stations`);
});

test('the grade only reaches its four tiles and samples the shipped surface exactly elsewhere', () => {
  for (let i = 0; i < shippedTiles.length; i++) {
    if (!TILES.includes(shippedTiles[i].tileId)) assert.equal(gradedTiles[i], shippedTiles[i]);
  }
  let checked = 0;
  for (const id of TILES) {
    const t = shippedTiles.find((x) => x.tileId === id), out = gradeField(id, t.ground);
    assert.equal(out.field.cellSizeM, FINE_M);
    for (let k = 0; k < 500; k++) {
      // A fixed scatter (no Math.random): points in 10 m cells the grade did not change.
      const x = t.ground.x0 + ((k * 37.31) % 500), z = t.ground.z0 + ((k * 91.7) % 500);
      const cell = Math.floor((z - t.ground.z0) / 10) * (t.ground.nx - 1) + Math.floor((x - t.ground.x0) / 10);
      if (out.changed.has(cell)) continue;
      assert(Math.abs(heightOnField(out.field, x, z) - heightOnField(t.ground, x, z)) < 1e-9, `${id} ${x} ${z}`);
      checked++;
    }
  }
  assert(checked > 1500);
});

test('the sim and the streamed city grade the same field to the same numbers', () => {
  for (const id of TILES) {
    const c = json(`${id}.collider.json`);
    const city = correctMarineDriveCollider({ tileId: id, ground: c.ground, buildings: c.buildings }).ground;
    const sim = gradedTiles.find((t) => t.tileId === id).ground;
    assert.equal(city.heights.length, sim.heights.length);
    assert(city.heights.every((h, i) => h === sim.heights[i]), id);
    assert.equal(gradedSource(city).original, c.ground);
  }
  // A collider passed again is not graded twice.
  const once = correctMarineDriveCollider({ tileId: 't-15_-3', ground: gradedTiles.find((t) => t.tileId === 't-15_-3').ground, buildings: [] });
  assert.equal(once.ground.cellSizeM, FINE_M);
});

test('kept footprints, open water and the far bridge site keep their shipped ground', () => {
  const y0 = ground(shipped), y1 = ground(graded);
  // Every lattice node inside a footprint keeps its height; footprints clear of the carriageways
  // keep the whole surface under them.
  const mc = arcLengths(MARINE_LINE), lc = arcLengths(LONG_LINE);
  for (const [id, ring] of Object.entries(KEPT_FOOTPRINTS)) {
    const clear = ring.every(([x, z]) => Math.abs(project(MARINE_LINE, mc, x, z).d) > 9.5 && Math.abs(project(LONG_LINE, lc, x, z).d) > 9.5);
    const xs = ring.map((p) => p[0]), zs = ring.map((p) => p[1]);
    for (let x = Math.ceil(Math.min(...xs) / FINE_M) * FINE_M; x <= Math.max(...xs); x += FINE_M) for (let z = Math.ceil(Math.min(...zs) / FINE_M) * FINE_M; z <= Math.max(...zs); z += FINE_M) {
      if (polygonDistance(ring, x, z) > 0) continue;
      assert(Math.abs(y1(x, z) - y0(x, z)) < 1e-6, `${id}: node ${x} ${z} moved`);
    }
    if (clear) for (const [x, z] of ring) assert(Math.abs(y1(x, z) - y0(x, z)) < 1e-6, `${id}: corner ${x} ${z}`);
  }
  for (const id of TILES) {
    const t = shippedTiles.find((x) => x.tileId === id), g = gradedTiles.find((x) => x.tileId === id).ground;
    for (let k = 0; k < g.nz; k += 2) for (let i = 0; i < g.nx; i += 2) {
      const x = g.x0 + i * FINE_M, z = g.z0 + k * FINE_M, before = heightOnField(t.ground, x, z), after = g.heights[k * g.nx + i];
      if (before <= SECTION.waterY) assert.equal(after, before, `${id}: water at ${x} ${z} became land`);
    }
  }
  // The Golden Gate Bridge south tower stands on its own pier 360 m out: nothing there moves.
  assert.equal(y1(-7415, -2049), y0(-7415, -2049));
});

test('the drawn-tile lookup reads the tile under a point, across tile borders', () => {
  for (const id of TILES) correctMarineDriveCollider({ tileId: id, ...json(`${id}.collider.json`) });
  for (const [x, z] of [[-7110, -1499.9], [-7110, -1500.1], [-7000.1, -1495], [-6999.9, -1495]]) {
    const g = gradeUnder(x, z);
    assert(g, `${x} ${z}`);
    assert(Math.abs(g.graded - meshGroundHeight(graded, x, z)) < 1e-9);
    assert(Math.abs(g.base - meshGroundHeight(shipped, x, z)) < 1e-9);
  }
  assert.equal(gradeUnder(-5000, -1000), null);
});

// ------------------------------------------------------------------ driving
/** A route over DataSF edges ([id, reversed]) as route.mjs builds the guided one. */
const edgesOf = (list) => list.map(([id, reverse]) => {
  const e = roads.edges.find((r) => r.id === id);
  return { id, name: e.name, points: reverse ? e.points.slice().reverse() : e.points, width: e.widthM, lanes: e.lanes, oneway: e.oneway };
});
const WEST = edgesOf([['c15184000', true], ['c19507000', false]]);
const EAST = edgesOf([['c19507000', true], ['c15184000', false]]);
const UP_LONG = edgesOf([['c19490000', true]]);

function ride(w, edges) {
  const route = makeRoute({ edges, districts: [] });
  const curbs = makeCurbs(route, roads, w);
  let car = spawnCab(w, route, 12), susp = restingSuspension(wheelSupports(car, curbs.contact));
  let maxStep = 0, maxPitch = 0, air = 0, prevY = car.y;
  for (let t = 0; t < 60 * 150; t++) {
    const pos = route.nearest(car.x, car.z);
    const advanced = advanceCab(w, car, tourInput(route, car, pos, null, 13.4), [], [], 1);
    ({ car, suspension: susp } = stepCurb(advanced, susp, curbs.contact, DT));
    if (t > 120) { maxStep = Math.max(maxStep, Math.abs(car.y - prevY)); maxPitch = Math.max(maxPitch, Math.abs(car.pitch)); if (!car.grounded) air++; }
    prevY = car.y;
    if (route.length - pos.s < 15) return { arrived: true, hits: car.hits, maxStep, maxPitch, air, seconds: t * DT };
  }
  return { arrived: false, s: route.nearest(car.x, car.z).s, hits: car.hits, maxStep, maxPitch, air };
}

test('the ride-along drives Marine Dr both ways on the graded bench without leaving the ground', () => {
  for (const edges of [WEST, EAST]) {
    const run = ride(graded, edges);
    assert(run.arrived, JSON.stringify(run));
    assert.equal(run.hits, 0, JSON.stringify(run));
    assert.equal(run.air, 0, `airborne ticks ${run.air}`);
    assert(run.maxPitch < 0.05, `pitch ${run.maxPitch}`);
    assert(run.maxStep < 0.012, `vertical step per tick ${run.maxStep}`);
  }
  // The same ride on the shipped ground pitches and leaves the ground on the sawtooth.
  const before = ride(shipped, WEST);
  assert(before.air > 0 || before.maxPitch > 0.1, JSON.stringify(before));
});

test('the ride-along climbs Long Ave from Marine Dr to Lincoln Blvd', () => {
  const run = ride(graded, UP_LONG);
  assert(run.arrived && run.hits === 0 && run.air === 0 && run.seconds > 20, JSON.stringify(run));
});

// ------------------------------------------------------------------ trees
test('the hillside trees stand on the bluff, off the graded bench, with unique ids', () => {
  const ids = new Set(json('street-trees.json').trees.map((t) => t[0]));
  const mc = arcLengths(MARINE_LINE), lc = arcLengths(LONG_LINE);
  assert(MARINE_DRIVE_TREES.length > 300);
  for (const [id, x, z, cls, h] of MARINE_DRIVE_TREES) {
    assert(!ids.has(id), `${id} clashes with a street tree`); ids.add(id);
    assert(cls === 0 || cls === 1);
    assert(h >= 8 && h <= 18);
    const m = project(MARINE_LINE, mc, x, z), l = project(LONG_LINE, lc, x, z);
    assert(m.d > 9 || m.beyond > 0, `${id} on Marine Dr`);
    assert(Math.abs(l.d) > 8.5 || l.beyond > 0, `${id} on Long Ave`);
  }
});

// ------------------------------------------------------------------ drawn tiles
function latticeMesh(field, matrix) {
  // A shipped-style ground mesh: one vertex per 10 m node, two triangles per cell, +y up.
  const pos = [], col = [], nor = [], idx = [], inv = matrix.clone().invert(), v = new THREE.Vector3();
  for (let k = 0; k < field.nz; k++) for (let i = 0; i < field.nx; i++) {
    v.set(field.x0 + i * 10, field.heights[k * field.nx + i], field.z0 + k * 10).applyMatrix4(inv);
    pos.push(v.x, v.y, v.z); col.push(0.4, 0.5, 0.3); nor.push(0, 1, 0);
  }
  for (let k = 0; k < field.nz - 1; k++) for (let i = 0; i < field.nx - 1; i++) {
    const a = k * field.nx + i;
    idx.push(a, a + field.nx, a + 1, a + field.nx + 1, a + 1, a + field.nx);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ name: 'ground' }));
  m.matrixAutoUpdate = false; m.matrix.copy(matrix); m.matrixWorld.copy(matrix);
  return m;
}

test('a graded tile redraws only its changed cells, on the graded lattice, facing up', () => {
  const id = 't-15_-3', c = json(`${id}.collider.json`);
  const g = correctMarineDriveCollider({ tileId: id, ...c }).ground, src = gradedSource(g);
  const matrix = new THREE.Matrix4().compose(new THREE.Vector3(-7250, 0, -1250), new THREE.Quaternion(), new THREE.Vector3(1 / 64, 1 / 64, 1 / 64));
  const mesh = latticeMesh(c.ground, matrix);
  const shippedTris = mesh.geometry.index.count / 3;
  const r = regradeGround(mesh, src.original, g, src.changed);
  assert.equal(r.removed, src.changed.size * 2);
  assert.equal(r.kept, shippedTris - r.removed);
  assert.equal(r.added, src.changed.size * 32);
  const pos = mesh.geometry.getAttribute('position'), index = mesh.geometry.getIndex(), v = new THREE.Vector3();
  const corners = [0, 1, 2].map(() => new THREE.Vector3());
  for (let t = 0; t < index.count; t += 3) {
    for (let k = 0; k < 3; k++) corners[k].fromBufferAttribute(pos, index.getX(t + k)).applyMatrix4(matrix);
    const n = new THREE.Vector3().subVectors(corners[1], corners[0]).cross(new THREE.Vector3().subVectors(corners[2], corners[0]));
    assert(n.y > 0, `triangle ${t / 3} faces down`);
  }
  for (const i of new Set(index.array)) {
    v.fromBufferAttribute(pos, i).applyMatrix4(matrix);
    assert(Math.abs(v.y - heightOnField(g, v.x, v.z)) < 0.02, `drawn vertex ${i} off the graded ground`);
  }
});

test('ground-level pavement moves with the grade; a tile it does not reach is untouched', () => {
  for (const id of TILES) correctMarineDriveCollider({ tileId: id, ...json(`${id}.collider.json`) });
  const g = gradedTiles.find((t) => t.tileId === 't-15_-3').ground;
  // One road triangle reaching 4 m into the next tile, 0.15 m above the shipped ground, and a deck 8 m up.
  const pts = [[-7100, -1494], [-7092, -1503], [-7108, -1504], [-7100, -1494]];
  const y0 = ground(shipped), y1 = ground(graded);
  const pos = pts.slice(0, 3).flatMap(([x, z]) => [x, y0(x, z) + 0.15, z]).concat([pts[3][0], y0(...pts[3]) + 8, pts[3][1]]);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  const road = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ name: 'road' }));
  const root = new THREE.Group(); root.add(road);
  const out = correctMarineDriveGltf('t-15_-3', root, correctMarineDriveCollider({ tileId: 't-15_-3', ...json('t-15_-3.collider.json') }).ground ?? g);
  assert.equal(out.pavement, 3);
  const p = road.geometry.getAttribute('position');
  for (let i = 0; i < 3; i++) assert(Math.abs(p.getY(i) - (y1(p.getX(i), p.getZ(i)) + 0.15)) < 0.01, `vertex ${i}`);
  assert(Math.abs(p.getY(3) - (y0(pts[3][0], pts[3][1]) + 8)) < 1e-4, 'the deck moved');
  const far = new THREE.Group(); far.add(new THREE.Mesh(geo.clone(), new THREE.MeshBasicMaterial({ name: 'road' })));
  assert.deepEqual(correctMarineDriveGltf('t-10_-3', far, json('t-10_-3.collider.json').ground), { tile: 't-10_-3', ground: null, pavement: 0 });
});

// ------------------------------------------------------------------ bridge
test('the bridge tower panels take the paint by day, glow as paint at night, and sit in front', () => {
  const paint = new THREE.MeshStandardMaterial({ name: 'paint_bridge_orange', color: new THREE.Color(0.527, 0.056, 0.025), roughness: 0.6 });
  const panels = new THREE.MeshStandardMaterial({ name: 'light_tower_outline', color: new THREE.Color(0.81, 0.68, 0.48), emissive: new THREE.Color(1, 0.69, 0.35) });
  const model = new THREE.Group(); model.name = 'landmark:golden-gate-bridge';
  model.add(new THREE.Mesh(new THREE.BufferGeometry(), paint), new THREE.Mesh(new THREE.BufferGeometry(), panels));
  const r = correctMarineDriveLandmark(model);
  assert.equal(r.strips, 1);
  assert(panels.color.equals(paint.color));
  assert(panels.emissive.r > panels.emissive.g * 5, 'the night glow is paint red, not cream');
  assert(panels.polygonOffset && panels.polygonOffsetFactor < 0 && panels.polygonOffsetUnits < 0);
  assert.equal(correctMarineDriveLandmark(model).strips, 0, 'a second pass changes nothing');
  const other = new THREE.Group(); other.name = 'landmark:bay-bridge-west';
  const keep = new THREE.MeshStandardMaterial({ name: 'light_tower_outline', color: new THREE.Color(0.81, 0.68, 0.48) });
  other.add(new THREE.Mesh(new THREE.BufferGeometry(), keep));
  assert.equal(correctMarineDriveLandmark(other), null);
  assert(!keep.polygonOffset);
});

test('the bridge paint is International Orange, not salmon', () => {
  const paint = new THREE.MeshStandardMaterial({ name: 'paint_bridge_orange' });
  const model = new THREE.Group(); model.name = 'landmark:golden-gate-bridge';
  model.add(new THREE.Mesh(new THREE.BufferGeometry(), paint));
  correctMarineDriveLandmark(model);
  const { r, g, b } = paint.color;   // linear
  assert(r > 0.45 && r < 0.6, `red ${r}`);
  assert(g < r * 0.14 && b < g, `green ${g} and blue ${b} stay low: a paler mix reads pink in soft light`);
});

test('the bridge takes the far land\'s air and its share of the scene fog', () => {
  const out = { ggHorizon: { value: new THREE.Vector3() }, ggAir: { value: new THREE.Vector3() } };
  // no far land (the bench, the low sky): no air term and the whole scene fog, as any other model
  assert.deepEqual(syncBridgeAir(null, out).ggAir.value.toArray(), [16000, 0, 1]);
  // (the sky's horizon is a vector, as art/sky.js makes it: copying it as a colour gave a black bridge)
  const land = { uHorizon: { value: new THREE.Vector3(0.4, 0.5, 0.6) }, uLandAir: { value: new THREE.Vector4(30000, 120, 0.7, 0.12) } };
  syncBridgeAir(land, out);
  assert.deepEqual(out.ggAir.value.toArray(), [30000, 1, 0.12]);
  assert.deepEqual(out.ggHorizon.value.toArray(), [0.4, 0.5, 0.6]);
  assert.deepEqual(syncBridgeAir({ ...land, uHorizon: { value: new THREE.Color(0.1, 0.2, 0.3) } }, out).ggHorizon.value.toArray().map((n) => +n.toFixed(6)), [0.1, 0.2, 0.3]);
  // the weather changes: the same uniforms follow it (marine fog keeps the whole fog)
  land.uLandAir.value.set(300, 200, 1, 1);
  assert.deepEqual(syncBridgeAir(land, out).ggAir.value.toArray(), [300, 1, 1]);
  // the fog of a bridge material: three's chunk with the depth scaled, nothing else changed
  const chunk = THREE.ShaderChunk.fog_fragment;
  const made = bridgeFog('a\n#include <fog_fragment>\nb', chunk);
  assert(!made.includes('#include <fog_fragment>') && made.includes('( vFogDepth * ggAir.z )'));
  assert.equal(made.replaceAll('( vFogDepth * ggAir.z )', 'vFogDepth'), 'a\n' + chunk + '\nb');
  // at dusk (scene fog 0.00032, the land's share 0.12) the far tower, 2.7 km off, keeps its colour
  const fog = (share) => 1 - Math.exp(-((0.00032 * share * 2700) ** 2));
  assert(fog(1) > 0.5 && fog(0.12) < 0.02);
});

test('the paint maps count only once all three can be drawn', () => {
  const tex = (version) => ({ value: { version } });
  const maps = { ggAlbedo: tex(1), ggNormal: tex(1), ggOrm: tex(0), ggReady: { value: 0 } };
  assert.equal(paintReady(maps, 3), false, 'a map the texture gate still holds (version 0) would draw black');
  assert.equal(paintReady(maps, 2), false);
  maps.ggOrm.value.version = 1;
  assert.equal(paintReady(maps, 2), false, 'not before all three files are in');
  assert.equal(paintReady(maps, 3), true);
  assert.equal(maps.ggReady.value, 1);
});
