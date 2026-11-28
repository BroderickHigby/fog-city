// node --test waterfront/fort-point/fort-point.spec-node.mjs
// Fort Point: the two GIS records it replaces are the shipped ones; the sim world and the
// streamed city colliders lose both and gain the fort's four parts, which cover the surveyed
// footprint exactly; nothing else in the tile changes; the drawn model stands on that
// footprint, under the bridge model, within its draw budget, and its parade covers the ground.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { decodeColliderPack } from '../../src/sim/pack.ts';
import { buildWorld, groundHeight } from '../../src/sim/world.ts';
import { toLocal } from '../../src/geo/project.ts';
import { prepareWorld } from '../world.mjs';
import {
  FORT_POINT, FORT_POINT_SOURCE_IDS, FORT_POINT_SOURCE_RECORDS, fortPointFootprint, isInsideFortPoint,
  fortPointDistance, fortPointTopAt, replaceFortPointCollider, replaceFortPointTiles, toWorld, toFort,
} from './index.mjs';
import { FLOOR_Y, LEVELS, OUTLINE, PARADE, LIGHTHOUSE, partOutlines, pointInRing, signedArea } from './site.mjs';
import { createFortPointModel } from './model.js';

const read = (f) => fs.readFileSync(new URL('../../public/tiles/sf/' + f, import.meta.url));
const pack = decodeColliderPack(new Uint8Array(read('world.colliders.bin')));
const tileJson = JSON.parse(read(`${FORT_POINT.tileId}.collider.json`));
const shippedTile = pack.tiles.find((t) => t.tileId === FORT_POINT.tileId);

test('the replaced records are the shipped podium and its LiDAR tower, unchanged', () => {
  for (const want of FORT_POINT_SOURCE_RECORDS) {
    for (const source of [shippedTile.buildings, tileJson.buildings]) {
      const got = source.find((b) => b.id === want.id);
      assert.ok(got, `${want.id} is in the shipped data`);
      assert.deepEqual(got.footprint.map((p) => p.map((v) => Math.round(v * 100) / 100)), want.footprint.map((p) => [...p]));
      assert.ok(Math.abs(got.baseY - want.baseY) < 0.01 && Math.abs(got.topY - want.topY) < 0.01, `${want.id} heights`);
    }
  }
  // The "tower" is LiDAR over the podium: the pipeline's own metadata says so.
  const tower = tileJson.buildings.find((b) => b.id === FORT_POINT_SOURCE_IDS[1]);
  assert.equal(tower.meta.towerOf, FORT_POINT_SOURCE_IDS[0]);
  assert.equal(tower.meta.heightSource, 'lidar');
  assert.ok(tower.meta.lidarM[1] > 60 && tower.meta.lidarM[0] < 16, 'a 15 m median under a 64 m maximum');
});

test('the footprint is the surveyed ring and its faces match the 2006 HSR face lengths', () => {
  assert.deepEqual(fortPointFootprint(), FORT_POINT_SOURCE_RECORDS[0].footprint.map((p) => [...p]));
  const ft = (i) => { const a = OUTLINE[i], b = OUTLINE[(i + 1) % OUTLINE.length]; return Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.3048; };
  // HSR "Exterior Elevations": east face 70 ft, north face 43, northwest face 140, west face ~130.
  for (const [edge, feet] of [[12, 70], [1, 43], [3, 140], [9, 130]]) assert.ok(Math.abs(ft(edge) - feet) < 4, `edge ${edge}: ${ft(edge).toFixed(1)} ft vs ${feet}`);
  // HABS card: 250 ft long and 150 ft wide, measured on the fort's own axes.
  // HABS card: 150 ft wide (gorge to the channel front) and about 250 ft long.
  const us = OUTLINE.map((p) => p[0]);
  assert.ok(Math.abs(OUTLINE[3][1] / 0.3048 - 150) < 5, `width ${(OUTLINE[3][1] / 0.3048).toFixed(1)} ft`);
  for (let i = 0; i < 4; i++) {
    const [u, v] = toFort(...toWorld(10 * i, 3 * i));
    assert.ok(Math.abs(u - 10 * i) < 1e-9 && Math.abs(v - 3 * i) < 1e-9, 'frame round trip');
  }
  assert.ok(Math.max(...us) - Math.min(...us) > 90);
});

test('the four collision parts tile the footprint exactly, with no overlap and no gap', () => {
  const parts = partOutlines();
  const area = (r) => Math.abs(signedArea(r));
  const sum = parts.reduce((s, p) => s + area(p.ring), 0);
  assert.ok(Math.abs(sum - area(OUTLINE)) < 0.5, `parts ${sum.toFixed(2)} m² vs footprint ${area(OUTLINE).toFixed(2)} m²`);
  let samples = 0;
  for (let u = -5; u <= 96; u += 0.73) {
    for (let v = -2; v <= 58; v += 0.71) {
      const inFort = pointInRing(OUTLINE, u, v), n = parts.filter((p) => pointInRing(p.ring, u, v)).length;
      assert.equal(n, inFort ? 1 : 0, `(${u.toFixed(2)}, ${v.toFixed(2)}) is in ${n} parts`);
      samples += inFort;
    }
  }
  assert.ok(samples > 6000);
});

test('the sim world and a streamed collider lose both records and gain the fort; nothing else changes', () => {
  const { tiles, replacement } = replaceFortPointTiles(pack.tiles);
  assert.equal(replacement.id, 'fort-point');
  assert.deepEqual(replacement.sources.map((b) => b.id).sort(), [...FORT_POINT_SOURCE_IDS].sort());
  for (let i = 0; i < tiles.length; i++) if (pack.tiles[i].tileId !== FORT_POINT.tileId) assert.equal(tiles[i], pack.tiles[i]);
  const after = tiles.find((t) => t.tileId === FORT_POINT.tileId);
  const others = (t) => t.buildings.filter((b) => !FORT_POINT_SOURCE_IDS.includes(b.id) && !b.id.startsWith('fort-point:'));
  assert.deepEqual(others(after), others(shippedTile));
  const parts = after.buildings.filter((b) => b.id.startsWith('fort-point:'));
  assert.deepEqual(parts.map((b) => b.id), ['fort-point:gorge', 'fort-point:east-casemates', 'fort-point:west-casemates', 'fort-point:parade']);
  for (const b of parts) {
    assert.equal(b.baseY, FORT_POINT_SOURCE_RECORDS[0].baseY);
    assert.ok(b.topY <= FLOOR_Y + LEVELS.gorgeParapet + 1e-9, `${b.id} top ${b.topY}`);
  }
  // Nothing within the footprint stands taller than the gorge parapet any more.
  const world = buildWorld([after]);
  for (const b of world.tiles[0].buildings) {
    const inside = b.footprint.some(([x, z]) => isInsideFortPoint(x, z, -0.01));
    if (inside) assert.ok(b.topY < 22, `${b.id} top ${b.topY}`);
  }
  // The streamed city collider gets the same parts, and an unrelated tile is returned as is.
  const json = replaceFortPointCollider({ tileId: tileJson.tileId, ground: tileJson.ground, buildings: tileJson.buildings });
  assert.deepEqual(json.buildings.filter((b) => b.id.startsWith('fort-point:')).map((b) => b.id), parts.map((b) => b.id));
  const other = pack.tiles.find((t) => t.tileId !== FORT_POINT.tileId);
  assert.equal(replaceFortPointCollider(other), other);
  assert.throws(() => replaceFortPointCollider({ tileId: 'x', buildings: [{ ...FORT_POINT_SOURCE_RECORDS[1] }] }), /without the podium/);
});

test('the waterfront sim world (world.mjs) carries the fort parts', () => {
  const { world } = prepareWorld(read('world.colliders.bin'), JSON.parse(read('roads.json')), JSON.parse(read('boundary.json')));
  const ids = world.tiles.find((t) => t.tileId === FORT_POINT.tileId).buildings.map((b) => b.id);
  for (const id of FORT_POINT_SOURCE_IDS) assert.ok(!ids.includes(id), `${id} removed`);
  for (const p of partOutlines()) assert.ok(ids.includes(p.id), `${p.id} present`);
});

test('the parade floor covers the shipped ground inside the courtyard', () => {
  const world = buildWorld([{ ...shippedTile, buildings: [] }]);
  let highest = -Infinity;
  for (let u = 17; u <= 69; u += 1) {
    for (let v = 12.6; v <= 38; v += 1) {
      if (!pointInRing(PARADE, u, v) && !(v < 15 && u > 19.6 && u < 69)) continue;
      highest = Math.max(highest, groundHeight(world, ...toWorld(u, v)));
    }
  }
  assert.ok(FLOOR_Y > highest, `floor ${FLOOR_Y} over ground ${highest.toFixed(2)}`);
});

test('the footprint API answers for neighbouring layers', () => {
  const [lx, lz] = toWorld(LIGHTHOUSE.u, LIGHTHOUSE.v);
  assert.ok(isInsideFortPoint(lx, lz));
  assert.ok(Math.abs(fortPointTopAt(lx, lz) - (FLOOR_Y + LIGHTHOUSE.top)) < 1e-9);
  const ferry = toLocal(37.7955, -122.3937);
  assert.equal(isInsideFortPoint(ferry.x, ferry.z), false);
  assert.equal(fortPointTopAt(ferry.x, ferry.z), null);
  const [gx, gz] = toWorld(35, -3);
  assert.ok(!isInsideFortPoint(gx, gz) && isInsideFortPoint(gx, gz, 3.5));
  assert.ok(Math.abs(fortPointDistance(gx, gz) - 3) < 0.01);
});

test('the model stands on the footprint, under the bridge, within its budget', async () => {
  const group = createFortPointModel();
  assert.equal(group.name, 'landmark:fort-point');
  const { stats } = group.userData;
  assert.ok(stats.triangles < 40000 && group.children.length <= 10, JSON.stringify(stats));
  assert.equal(stats.embrasures, 90, '30 gun rooms on each of three tiers (HABS)');
  assert.ok(stats.casemateOpenings >= 40, 'the arcaded courtyard');
  let maxOut = 0, top = -Infinity, nonFinite = 0;
  for (const mesh of group.children) {
    const p = mesh.geometry.getAttribute('position').array;
    for (let i = 0; i < p.length; i += 3) {
      if (!Number.isFinite(p[i] + p[i + 1] + p[i + 2])) { nonFinite++; continue; }
      const x = p[i] + toWorld(0, 0)[0], z = p[i + 2] + toWorld(0, 0)[1];
      if (!isInsideFortPoint(x, z)) maxOut = Math.max(maxOut, fortPointDistance(x, z));
      top = Math.max(top, p[i + 1]);
    }
  }
  assert.equal(nonFinite, 0);
  // Trim stands proud of the walls by centimetres; only the sally port ramp reaches 3 m out.
  assert.ok(maxOut < 3.2, `geometry ${maxOut.toFixed(2)} m outside the footprint`);
  assert.ok(FLOOR_Y + top < 33, `top ${(FLOOR_Y + top).toFixed(2)} m`);

  // The bridge model passes over the fort's west half: everything drawn under its deck stays
  // well below the lowest bridge triangle there.
  const { NodeIO } = await import('@gltf-transform/core');
  const { ALL_EXTENSIONS } = await import('@gltf-transform/extensions');
  const { MeshoptDecoder } = await import('meshoptimizer');
  await MeshoptDecoder.ready;
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
  const lm = JSON.parse(fs.readFileSync(new URL('../../content/landmarks.json', import.meta.url))).landmarks.find((l) => l.id === 'golden-gate-bridge');
  const bridgeDoc = await io.read(new URL('../../public/' + lm.model, import.meta.url).pathname);
  const o = toLocal(lm.lat, lm.lon), h = (lm.headingDeg * Math.PI) / 180;
  let underside = Infinity;
  for (const mesh of bridgeDoc.getRoot().listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      const pos = prim.getAttribute('POSITION'), idx = prim.getIndices(), n = idx ? idx.getCount() : pos.getCount();
      for (let i = 0; i < n; i += 3) {
        const vs = [0, 1, 2].map((k) => pos.getElement(idx ? idx.getScalar(i + k) : i + k, []));
        const w = vs.map(([mx, my, mz]) => [o.x + mx * Math.cos(h) - mz * Math.sin(h), my, o.z + mx * Math.sin(h) + mz * Math.cos(h)]);
        const cx = (w[0][0] + w[1][0] + w[2][0]) / 3, cz = (w[0][2] + w[1][2] + w[2][2]) / 3;
        if (isInsideFortPoint(cx, cz)) underside = Math.min(underside, w[0][1], w[1][1], w[2][1]);
      }
    }
  }
  assert.ok(Number.isFinite(underside), 'the bridge model passes over the fort');
  assert.ok(underside > 30, `bridge underside ${underside.toFixed(1)} m`);
  assert.ok(FLOOR_Y + LIGHTHOUSE.top < underside - 8, `light ${(FLOOR_Y + LIGHTHOUSE.top).toFixed(1)} m under bridge ${underside.toFixed(1)} m`);
  assert.ok(FORT_POINT_SOURCE_RECORDS[1].topY > underside, 'the replaced LiDAR tower reached the bridge');
});
