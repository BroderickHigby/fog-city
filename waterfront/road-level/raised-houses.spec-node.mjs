import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { Vector3 } from 'three';
import { createTileLoader } from '../../src/render/gltf-loader.ts';
import { heightOnField, pointInPolygon } from '../../src/sim/world.ts';
import { loadRaceCity } from '../race/field-table.mjs';
import { tileIdAt } from './index.mjs';
import { RAISED, raiseWalls } from './raised-houses.mjs';

const read = name => readFileSync(new URL('../../public/tiles/sf/' + name, import.meta.url));
const RISE = .8, SHARE = .5; // m that the level streets may add under a house, and how much of its height may then stand in the ground
const AUTHORED = /^(highway|soma-square)-/; // walls beside the highway and a podium: built into the ground

test('no house of the city is sunk by a level street beside it', async () => {
  const city = await loadRaceCity();
  city.ground(0, 0);
  const survey = new Map(), sunk = [];
  const before = (x, z) => {
    const id = tileIdAt(x, z), file = new URL('../../public/tiles/sf/' + id + '.collider.json', import.meta.url);
    if (!survey.has(id)) survey.set(id, existsSync(file) ? JSON.parse(readFileSync(file)).ground : null);
    return survey.get(id) ? heightOnField(survey.get(id), x, z) : Infinity;
  };
  let houses = 0;
  for (const b of new Set([...city.world.cells.values()].flat())) {
    if (!b.footprint?.length || b.baseY === undefined) continue;
    houses++;
    const now = Math.min(...b.footprint.map(p => city.ground(...p)));
    if (now - b.baseY > SHARE * (b.topY - b.baseY) && now - Math.min(...b.footprint.map(p => before(...p))) > RISE && b.baseY > 1.5 && !AUTHORED.test(b.id)) sunk.push(b.id);
  }
  assert.ok(houses > 100000, houses + ' houses looked at');
  assert.deepEqual(sunk, []);
});

test('a raised house keeps its height, and only it moves', async () => {
  for (const r of RAISED) {
    const bytes = read(r.tile + '.glb'), { scene } = await createTileLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '');
    scene.updateMatrixWorld(true);
    let mesh = null;
    scene.traverse(o => { if (o.isMesh && /building/i.test(o.name + o.material.name)) mesh = o; });
    const position = mesh.geometry.getAttribute('position'), p = new Vector3();
    const all = () => Array.from({ length: position.count }, (_, i) => p.fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld).clone());
    const was = all(), record = JSON.parse(read(r.tile + '.collider.json')).buildings.find(b => b.id === r.id);
    assert.deepEqual(record.footprint, r.footprint);
    const moved = raiseWalls(r.tile, mesh.geometry, mesh.matrixWorld), now = all();
    const up = now.flatMap((v, i) => v.y - was[i].y > .01 ? [i] : []);
    assert.equal(up.length, moved);
    assert.ok(moved >= 3 * r.footprint.length, moved + ' vertices');
    for (const i of up) assert.ok(Math.abs(now[i].y - was[i].y - r.up) < .02);
    assert.ok(Math.abs(Math.max(...up.map(i => was[i].y)) - record.topY) < 1.5, 'its roof is among them, and no taller neighbor: ' + Math.max(...up.map(i => was[i].y)));
    assert.ok(!was.some((v, i) => !up.includes(i) && pointInPolygon(v.x, v.z, r.footprint)), 'nothing of it stays behind');
  }
});
