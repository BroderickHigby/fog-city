import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { Group, Matrix4 } from 'three';
import { createTileLoader } from '../../src/render/gltf-loader.ts';
import { addBuilding, facadeGrid, MeshBuilder } from '../../src/render/tile-geometry.ts';
import { geometryFromMeshData } from '../../src/render/props.ts';
import { characterizeBuildings } from '../../src/render/building-character.ts';
import { windowProfileRect } from '../../src/render/building-window-profile.ts';
import { createPacificaFacade } from './pacifica.mjs';

const tile = 't-21_7', parcel = '201006.0002818';
const file = ext => readFileSync(new URL('../../public/tiles/sf/' + tile + ext, import.meta.url));
const colliders = new Map(JSON.parse(file('.collider.json')).buildings.map(b => [b.id, b]));

async function geometry(format) {
  if (format === 'fallback') {
    const builder = new MeshBuilder({uv: true, facade: true});
    for (const b of colliders.values()) addBuilding(builder, b);
    return [geometryFromMeshData(builder.build()), new Matrix4()];
  }
  const bytes = file('.glb');
  const { scene } = await createTileLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '');
  scene.updateMatrixWorld(true);
  const mesh = scene.getObjectByName('buildings');
  mesh.geometry.userData.fcBuildings = mesh.userData.buildings;
  return [mesh.geometry, mesh.matrixWorld];
}

for (const format of ['compressed GLB', 'fallback']) {
  test(format + ' centers all 14 Pacifica bays without changing the mesh, roof or neighbours', async () => {
    const [geo, matrix] = await geometry(format);
    const original = geo.clone();
    const record = structuredClone(colliders.get(parcel));
    characterizeBuildings(original, matrix, colliders);
    const front = createPacificaFacade(), group = new Group();
    front.prepare('t-20_7', geo, matrix, group);
    assert.equal(geo.attributes.uv.version, 0);
    front.prepare(tile, geo, matrix, group);
    const building = characterizeBuildings(geo, matrix, colliders).find(b => b.id === parcel);
    front.mount(group);

    assert.deepEqual(geo.index.array, original.index.array);
    assert.deepEqual(geo.userData.fcBuildings, original.userData.fcBuildings);
    assert.deepEqual(geo.attributes.position.array, original.attributes.position.array);
    assert.deepEqual(geo.attributes._facade.array, original.attributes._facade.array);
    assert.deepEqual(colliders.get(parcel), record);
    const { uv, color, _building: identity, _frontage: paint } = geo.attributes;
    const colors = new Set();
    for (const [id, start, count] of geo.userData.fcBuildings) {
      for (let n = start; n < start + count; n++) {
        const i = geo.index.getX(n);
        if (id === parcel && geo.attributes._facade.getW(i) < .5) {
          assert.ok(identity.getX(i) < .55 && identity.getW(i) === 3, 'residential stucco and rectangular openings');
          assert.equal(paint.getX(i) + paint.getY(i) + paint.getZ(i), 0, 'vertex paint enabled');
          colors.add([color.getX(i), color.getY(i), color.getZ(i)].join());
          assert.equal(uv.getY(i), original.attributes.uv.getY(i));
        } else {
          for (const name of ['color', 'uv', '_frontage', '_building']) {
            const a = geo.attributes[name], b = original.attributes[name];
            for (let k = 0; k < a.itemSize; k++) assert.equal(a.getComponent(i,k), b.getComponent(i,k));
          }
        }
      }
    }
    assert.equal(colors.size, 5);
    const grid = facadeGrid(building.facade.storeyM, building.facade.glazing);
    const [left, right] = windowProfileRect(grid.win, building.family, building.seed);
    const bays = building.walls.filter(w => w.nx < -.9 && w.bz - w.az > 3.3 && w.bz - w.az < 3.7);
    assert.equal(bays.length, 14);
    for (const w of bays) {
      const mid = (w.u0 + w.u1) / (2 * grid.colW);
      assert.ok(Math.abs(mid % 1 - .5) < .0001);
      assert.ok(w.u1 - w.u0 < grid.colW, 'one picture window');
    }
    for (const w of building.walls) {
      for (const u of [w.u0, w.u1]) {
        const phase = u / grid.colW % 1;
        assert.ok(phase < left - .04 || phase > right + .04, 'no glass across a corner');
      }
    }
    original.dispose();
    geo.dispose();
  });
}

test('unregistered or moved parcels keep their original UVs and paint', async () => {
  const [geo, matrix] = await geometry('compressed GLB');
  const front = createPacificaFacade(), group = new Group();
  const original = geo.attributes.uv.array.slice();
  const moved = matrix.clone();
  moved.elements[12] += 4;
  front.prepare(tile, geo, moved, group);
  geo.userData.fcBuildings = geo.userData.fcBuildings.filter(([id]) => id !== parcel);
  front.prepare(tile, geo, matrix, group);
  front.mount(group);
  assert.deepEqual(geo.attributes.uv.array, original);
  assert.equal(geo.attributes.color.version, 0);
  geo.dispose();
});
