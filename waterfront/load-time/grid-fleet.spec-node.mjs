import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { getBounds, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { Box3, Group, Scene, Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { createTileLoader } from '../../src/render/gltf-loader.ts';
import { loadGridFleet, loadedFamily, vehicleFamily, vehicleFamilyFar, vehicleFamilyTiers } from '../family-models.js';
import { createGridBody } from '../race/field-game.js';
import { GRID_FAMILIES, gridFleetBytes } from './grid-fleet.mjs';

const source = fileURLToPath(new URL('../../public/', import.meta.url));
const fleet = join(source, 'models/waterfront-fleet');

test('one smaller grid download retains the mid silhouettes, wheels and separate glass on painted rivals', async () => {
  const bytes = await gridFleetBytes(source);
  const { scene } = await createTileLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '');
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
  const distant = await Promise.all(GRID_FAMILIES.map(id => readFile(join(fleet, id + '.lod2.glb'))));
  assert.ok(bytes.length < distant.reduce((sum, b) => sum + b.length, 0));
  assert.ok(gzipSync(bytes).length < distant.reduce((sum, b) => sum + gzipSync(b).length, 0));

  for (const id of GRID_FAMILIES) {
    const car = scene.getObjectByName(id);
    assert.ok(car?.userData.authored, id);
    const mid = (await io.read(join(fleet, id + '.glb'))).getRoot().listScenes()[0];
    const bounds = getBounds(mid), box = new Box3().setFromObject(car, true);
    for (const edge of ['min', 'max'])
      assert.ok(box[edge].distanceTo(new Vector3(...bounds[edge])) < .001, id + ' ' + edge);

    let indices = 0;
    const wheels = new Set(), point = new Vector3();
    car.traverse(o => {
      if (!o.isMesh) return;
      indices += o.geometry.index.count;
      if (o.material.name !== 'trim') return;
      assert.ok(o.material.vertexColors);
      const { position, color } = o.geometry.attributes;
      for (let i = 0; i < position.count; i++) {
        const { x, y, z } = point.fromBufferAttribute(position, i).applyMatrix4(o.matrixWorld);
        if (y < .05 && Math.abs(x) > .5 && Math.abs(z) > .7 && color.getX(i) < .08)
          wheels.add(Math.sign(x) + ':' + Math.sign(z));
      }
    });
    assert.equal(wheels.size, 4, id + ' tyre contact patches');
    let expected = 0;
    mid.traverse(node => {
      for (const p of node.getMesh()?.listPrimitives() ?? []) expected += p.getIndices().getCount();
    });
    assert.equal(indices, expected, id + ' keeps every mid triangle');

    const glass = car.getObjectsByProperty('isMesh', true).find(o => o.material.name === 'fleet_glass');
    const original = glass.material.color.clone();
    const stage = new Scene(), body = createGridBody(stage, id, '#ff6600', () => car);
    body.draw({ x: 0, y: 0, z: 0, heading: 0, pitch: 0, roll: 0 });
    const roles = new Map();
    stage.traverse(o => { if (o.isMesh) roles.set(o.material.name, o.material); });
    assert.equal(roles.get('paint').color.getHexString(), 'ff6600', id);
    assert.ok(original.b > original.r && original.r < .15, id + ' dark glass');
    assert.ok(roles.get('fleet_glass').color.equals(original), id + ' untinted glass');
    assert.ok(roles.get('rear_lens').emissive.r > .3, id + ' rear lights');
    assert.equal(roles.size, 4, id + ' batches trim and wheels');
    assert.equal(roles.get('trim').color.getHexString(), 'ffffff', id);
    body.release();
  }
});

test('missing grid file or family falls back to the distant mesh and then the mid mesh', async t => {
  const far = new Group(), mid = new Group();
  const load = t.mock.method(GLTFLoader.prototype, 'loadAsync', async url => {
    if (url.endsWith('/partial.glb')) return { scene: new Group() };
    if (url.endsWith('/sedan.lod2.glb')) return { scene: far };
    if (url.endsWith('/compact-hatch.glb')) return { scene: mid };
    throw Error('Missing ' + url);
  });
  loadGridFleet({ file: 'missing.glb', families: ['sedan'] });
  assert.equal(await vehicleFamilyFar('bay-fastback'), far);
  loadGridFleet({ file: 'partial.glb', families: ['compact-hatch'] });
  assert.equal(await vehicleFamilyFar('compact-hatch'), mid);
  assert.deepEqual(load.mock.calls.map(c => c.arguments[0].split('/').at(-1)), [
    'missing.glb', 'sedan.lod2.glb', 'partial.glb', 'compact-hatch.lod2.glb', 'compact-hatch.glb',
  ]);
});

test('grid models share one request and a late arrival never displaces a higher tier', async t => {
  const families = ['utility-suv', 'short-pickup', 'riptide-spider'];
  const scene = new Group(), pending = Promise.withResolvers();
  for (const name of families) scene.add(Object.assign(new Group(), { name }));
  const load = t.mock.method(GLTFLoader.prototype, 'loadAsync', async url =>
    url.endsWith('/grid.glb') ? pending.promise : { scene: new Group() });
  loadGridFleet({ file: 'grid.glb', families });
  const starters = Promise.all(families.map(vehicleFamilyFar));
  assert.equal(load.mock.callCount(), 1);
  const mid = await vehicleFamily('short-pickup');
  const { near } = await vehicleFamilyTiers('riptide-spider');
  pending.resolve({ scene });
  assert.deepEqual(await starters, scene.children);
  assert.equal(loadedFamily('utility-suv'), scene.children[0]);
  assert.equal(loadedFamily('short-pickup'), mid);
  assert.equal(loadedFamily('riptide-spider'), near);
});
