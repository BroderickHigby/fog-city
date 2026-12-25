// The first route (the opening race from the Ferry Building, then the fare to Fort Point) keeps its
// lanes free of walls and hydrants, and the corrected streets hold together: road graph, junction
// paint, signals and the baked pavement.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from 'three';
import { decodeColliderPack } from '../../src/sim/pack.ts';
import { blocksBand, groundHeight, nearbyBuildings, pointInPolygon } from '../../src/sim/world.ts';
import { createTileLoader } from '../../src/render/gltf-loader.ts';
import { drapePavement } from '../../src/render/pavement-drape.ts';
import { firstRoute } from '../../scripts/qa/waterfront/route-audit/route.mjs';
import { onOldRibbon } from '../presidio/pavement.js';
import { hydrantSpots } from './hydrant-spots.mjs';
import { createJunctionTop } from './paving-height.mjs';
import { BAY_AFTER, BAY_BEFORE, BAY_NODES, BAY_STREET, MARINE_BEND, WIDTH_FIXES, correctStreetWidths, correctStreetWidthDetail } from './street-widths.mjs';
import { applyStreetFits } from './street-fits.mjs';
import { correctStreetWidthTile, streetWidthSteps, widthFixesIn } from './street-width-ribbons.js';
import { NODES, pipelineDetail, streetWidthDetail } from './street-widths-make.mjs';

const dir = new URL('../../public/tiles/sf/', import.meta.url);
const read = (f) => fs.readFileSync(new URL(f, dir)), json = (f) => JSON.parse(read(f));
const raw = json('roads.json');
const { city, route } = await firstRoute();
const wallAt = (x, z, reach = 0.1) => {
  const y = groundHeight(city.world, x, z);
  return nearbyBuildings(city.world, x, z, reach).find((b) => pointInPolygon(x, z, b.footprint) && blocksBand(b, y + 0.15, y + 1.65))?.id ?? null;
};

test('no wall stands in a lane of the first route, checked every 5 m from curb to curb', () => {
  const hits = [];
  assert(route.length > 1700, `${route.length} places`);
  for (const p of route) for (let o = -p.w / 2; o <= p.w / 2 + 0.01; o += 0.25) {
    const id = wallAt(p.x + Math.cos(p.h) * o, p.z + Math.sin(p.h) * o);
    if (id) hits.push(`${p.leg} ${p.s} ${p.name} ${o}: ${id}`);
  }
  assert.deepEqual(hits, []);
});

test('Bay Street has room for a sidewalk on both sides of its corrected blocks', () => {
  for (const id of BAY_STREET.edges.slice(1, -1)) {
    const [a, b] = BAY_AFTER[id], l = Math.hypot(b[0] - a[0], b[1] - a[1]), nx = -(b[1] - a[1]) / l, nz = (b[0] - a[0]) / l;
    for (const side of [-1, 1]) {
      const room = [];
      for (let t = 12; t < l - 12; t += 2) {
        let d = 0;
        while (d < 6 && !wallAt(a[0] + (b[0] - a[0]) * t / l + nx * side * (7.5 + d), a[1] + (b[1] - a[1]) * t / l + nz * side * (7.5 + d))) d += 0.1;
        room.push(d);
      }
      room.sort((p, q) => p - q);
      if (room.length) assert(room[room.length >> 1] > 1.5, `${id} side ${side}: median ${room[room.length >> 1].toFixed(1)} m`);
    }
  }
});

test('no fire hydrant stands in a carriageway or on a crossing; only the ones that did have moved', () => {
  const rows = json('hydrants.json').hydrants, wall = (x, z) => !!nearbyBuildings(city.world, x, z, 0.3).some((b) => pointInPolygon(x, z, b.footprint));
  const top = createJunctionTop(json('street-markings.json').junctions, () => 0), crossing = (x, z) => top(x, z) !== null;
  const out = hydrantSpots(rows, city.roads, wall, crossing), moved = out.filter((h) => h.moved), before = new Map(rows.map((h) => [h.id, h]));
  assert.equal(out.length, rows.length);
  assert(moved.length > 0 && moved.length < 120, `${moved.length} moved`);
  for (const h of moved) {
    assert(Math.hypot(h.x - before.get(h.id).x, h.z - before.get(h.id).z) <= 14.01);
    assert(!wall(h.x, h.z));
  }
  assert.deepEqual(out.filter((h) => crossing(h.x, h.z)).map((h) => h.id), [], 'none on a crossing');
  // (this one left its lane for the open middle of the crossing at the Ferry Building when only the lanes counted)
  assert(hydrantSpots(rows, city.roads, wall).some((h) => h.id === 'h-db9513d128' && crossing(h.x, h.z)));
  assert.equal(hydrantSpots(out, city.roads, wall, crossing).filter((h, i) => h.x !== out[i].x || h.z !== out[i].z).length, 0, 'a second pass moves nothing');
});

test('only the corrected streets and the cross streets\' ends on them change', () => {
  const text = JSON.stringify(raw), out = correctStreetWidths(raw), fixed = new Set(WIDTH_FIXES.map((f) => f.id));
  assert.equal(JSON.stringify(raw), text, 'input unchanged');
  const nodes = new Map(out.nodes.map((n) => [n.id, n]));
  raw.edges.forEach((e, i) => {
    const f = out.edges[i];
    assert.equal(f.id, e.id);
    if (!fixed.has(e.id) && !BAY_NODES[e.a] && !BAY_NODES[e.b]) { assert.equal(f, e); return; }
    assert.deepEqual(f.points[0], [nodes.get(f.a).x, nodes.get(f.a).z], `${e.id} starts on its node`);
    assert.deepEqual(f.points.at(-1), [nodes.get(f.b).x, nodes.get(f.b).z], `${e.id} ends on its node`);
    if (!fixed.has(e.id)) assert.equal(f.widthM, e.widthM);
  });
  // The north kerb of the moved blocks stays: 9 m from the old line, 7.5 m from the new one.
  for (const id of BAY_STREET.edges.slice(1, -1)) for (const k of [0, 1]) assert(Math.abs(Math.hypot(BAY_AFTER[id][k][0] - BAY_BEFORE[id][k][0], BAY_AFTER[id][k][1] - BAY_BEFORE[id][k][1]) - 1.5) < 0.02);
  assert.equal(correctStreetWidths(out), out, 'idempotent');
  const survey = { ...raw, surveyWidths: true };
  assert.equal(correctStreetWidths(survey), survey, 'a file that keeps the survey\'s widths (the phone race)');
  const other = { nodes: [], edges: raw.edges.filter((e) => !fixed.has(e.id)) };
  assert.equal(correctStreetWidths(other), other, 'another world passes through');
  const bad = structuredClone(raw);
  bad.edges.find((e) => e.id === MARINE_BEND.edge).widthM = 12;
  assert.throws(() => correctStreetWidths(bad), /not the record/);
});

test('junction paint, signals and corner posts are the pipeline\'s own on the corrected roads', () => {
  const shipped = { markings: json('street-markings.json'), furniture: json('street-furniture.json'), signs: json('street-signs.json') };
  const same = pipelineDetail(raw), here = new Set(NODES);
  assert.deepEqual(same.junctions, shipped.markings.junctions.filter((j) => here.has(j.id)), 'the method gives the shipped records on the shipped roads');
  assert.deepEqual(same.signals, shipped.furniture.signals.filter((s) => here.has(s.node)));
  const { source, ...committed } = json('../../../waterfront/street-fixes/street-widths.json');
  assert.deepEqual(committed, JSON.parse(JSON.stringify(streetWidthDetail())), 'street-widths.json is up to date');
  const out = correctStreetWidthDetail(shipped);
  assert.equal(out.markings.junctions.length, shipped.markings.junctions.length);
  assert.equal(out.furniture.signals.length, shipped.furniture.signals.length);
  for (const s of [...out.furniture.signals.filter((s) => here.has(s.node)), ...out.signs.corners.filter((c) => BAY_NODES[c.node])]) assert.equal(wallAt(s.x, s.z), null, `${s.id} is not in a wall`);
});

test('the baked pavement of every corrected street is replaced in its tiles', async () => {
  const tiles = decodeColliderPack(read('world.colliders.bin')).tiles, fields = tiles.map((t) => t.ground);
  const names = tiles.map((t) => t.tileId).filter((id) => { const [x, z] = id.slice(1).split('_').map(Number); return widthFixesIn([x * 500, z * 500, x * 500 + 500, z * 500 + 500]).length; });
  assert(names.length >= 6, names.join());
  let removed = 0;
  for (const name of names) {
    const buf = read(`${name}.glb`), gltf = await createTileLoader().parseAsync(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), '');
    const group = new THREE.Group(); group.name = `tile:${name}`; group.add(gltf.scene); group.updateMatrixWorld(true);
    let mesh = null;
    gltf.scene.traverse((o) => { if (!o.isMesh || o.name !== 'roads') return; const d = drapePavement(o.geometry, o.matrixWorld, fields); if (d) o.geometry = d; mesh = o; });
    if (!mesh) continue;
    const result = correctStreetWidthTile(group, fields);
    removed += result.removed;
    if (result.removed) assert(result.added > 0, name);
    const pos = mesh.geometry.getAttribute('position'), uv = mesh.geometry.getAttribute('uv'), index = mesh.geometry.getIndex(), v = new THREE.Vector3();
    for (let t = 0; t < (index?.count ?? pos.count); t += 3) {
      const c = [0, 1, 2].map((k) => { const i = index ? index.getX(t + k) : t + k; v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld); return { x: v.x, z: v.z, u: uv.getX(i), s: uv.getY(i) }; });
      // No triangle reaches past a corrected kerb line with that street's own coordinates.
      for (const f of WIDTH_FIXES) if (c.every((p) => onOldRibbon(f.before, f.was / 2, p.x, p.z, p.u, p.s))) for (const p of c) {
        let d = Infinity;
        for (let i = 1; i < f.after.length; i++) { const [ax, az] = f.after[i - 1], [bx, bz] = f.after[i], dx = bx - ax, dz = bz - az, k = Math.max(0, Math.min(1, ((p.x - ax) * dx + (p.z - az) * dz) / (dx * dx + dz * dz))); d = Math.min(d, Math.hypot(p.x - ax - dx * k, p.z - az - dz * k)); }
        assert(d < f.widthM / 2 + 0.6, `${name} ${f.id}: ${d.toFixed(2)} m from the line`);
      }
    }
    assert.equal(correctStreetWidthTile(group, fields).removed, 0, 'once only');
  }
  assert(removed > 1000, `${removed} triangles replaced`);
});

test('a tile with long winding streets is corrected in small steps: no more than 60 triangles are read in one frame', async () => {
  // (Yerba Buena Island: one of its roads has 611 points. Read 2,000 triangles at a time, it held one frame for over half a second)
  const tiles = decodeColliderPack(read('world.colliders.bin')).tiles, fields = tiles.map((t) => t.ground), name = 't4_-4';
  const buf = read(`${name}.glb`), gltf = await createTileLoader().parseAsync(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), '');
  const group = new THREE.Group(); group.name = `tile:${name}`; group.add(gltf.scene); group.updateMatrixWorld(true);
  let triangles = 0;
  gltf.scene.traverse((o) => { if (o.isMesh && o.name === 'roads') triangles += (o.geometry.index?.count ?? o.geometry.getAttribute('position').count) / 3; });
  const it = streetWidthSteps(group, fields, city.roads);
  let steps = 0, r;
  do { r = it.next(); steps++; } while (!r.done);
  assert(r.value.removed > 0 && r.value.added > 0, JSON.stringify(r.value));
  assert(steps >= triangles / 60, `${steps} steps for ${triangles} triangles`);
});

test('a pole or corner that street-fits.json moved keeps its place over the corrected tables', () => {
  const signal = json('street-furniture.json').signals.find((r) => correctStreetWidthDetail({ furniture: { signals: [r] } }).furniture.signals[0].x !== r.x);
  const furniture = applyStreetFits('street-furniture.json', { signals: [signal] }, { 'street-furniture.json': { signals: [{ id: signal.id, x: 1, z: 2 }] } });
  const [over] = correctStreetWidthDetail({ furniture }).furniture.signals, [plain] = correctStreetWidthDetail({ furniture: { signals: [signal] } }).furniture.signals;
  assert.deepEqual([over.x, over.z], [1, 2]);
  assert.equal(over.heading, plain.heading);
  assert.notDeepEqual([plain.x, plain.z], [signal.x, signal.z]);
});
