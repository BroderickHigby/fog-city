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
import { GRID_FAMILIES, gridFleetBytes, plateOf, toSheet } from './grid-fleet.mjs';

// (the starters carry one small picture, their plate sheet: Node has no picture decoder)
globalThis.self ??= globalThis;
globalThis.createImageBitmap ??= async () => ({ width: 384, height: 96, close() {} });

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
    // Restyling gives the hatch and SUV a contrasting roof. Check the decoded
    // starter against the actual mid body, including the fade along the pillars.
    const paint = car.getObjectsByProperty('isMesh', true).find(o => o.material.name === 'paint');
    const { position, color } = paint.geometry.attributes;
    const roof = id === 'compact-hatch' || id === 'utility-suv';
    assert.ok(roles.get('paint').vertexColors, id + ' multiplies the rival paint by the body colours');
    const sourcePaint = [];
    mid.traverse(node => {
      for (const p of node.getMesh()?.listPrimitives() ?? []) {
        if (p.getMaterial().getName() !== 'paint') continue;
        const mask = p.getAttribute('COLOR_0');
        for (let i = 0; i < p.getAttribute('POSITION').getCount(); i++)
          sourcePaint.push(mask ? mask.getElement(i, [])[0] : 1);
      }
    });
    assert.equal(sourcePaint.length, position.count);
    assert.equal(sourcePaint.some(c => c < .03), roof, id + ' source canopy');
    for (let i = 0; i < position.count; i++) {
      const c = sourcePaint[i];
      assert.ok([color.getX(i), color.getY(i), color.getZ(i)].every(v => Math.abs(c - v) < 1 / 255), id + ' paint ' + i);
    }
    assert.ok(original.b > original.r && original.r < .15, id + ' dark glass');
    assert.ok(roles.get('fleet_glass').color.equals(original), id + ' untinted glass');
    assert.ok(roles.get('rear_lens').emissive.r > .3, id + ' rear lights');
    assert.equal(roles.size, 4, id + ' batches trim and wheels');
    assert.equal(roles.get('trim').color.getHexString(), 'ffffff', id);
    assert.ok(roles.get('trim').map, id + ' plate sheet');
    body.release();
  }
});

test('a plate triangle is one whose corners all lie in a plate box, and it lands in that plate\'s cell', () => {
  const plate = { from: [.2, .4, .4, .5], to: [.5, 0, 1, .5] }, other = { from: [.6, .6, .7, .7], to: [0, 0, .5, .5] };
  assert.equal(plateOf([[.2, .4], [.4, .4], [.4, .5]], [other, plate]), plate);
  assert.equal(plateOf([[.199, .4], [.4, .501], [.3, .45]], [plate]), plate, 'a corner may lie two texels out');
  assert.equal(plateOf([[.2, .4], [.4, .4], [.45, .5]], [plate]), null, 'a body triangle that only touches the plate');
  assert.equal(plateOf([[.2, .4], [.4, .4], [.65, .65]], [plate, other]), null, 'corners in two plates');
  assert.deepEqual(toSheet([.2, .4], plate), [.5, 0]);
  assert.deepEqual(toSheet([.3, .5], plate), [.75, .5]);
  assert.deepEqual(toSheet([.41, .39], plate), [1, 0], 'never outside its cell: the next cell is another car\'s plate');
});

test('each starter shows its own number plates front and rear and keeps its trim colours', async () => {
  const table = JSON.parse(await readFile(new URL('./grid-plates/plates.json', import.meta.url), 'utf8'));
  const bytes = await gridFleetBytes(source);
  const { scene } = await createTileLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '');
  const inside = ([u, v], [u0, v0, u1, v1], e = 1e-4) => u >= u0 - e && u <= u1 + e && v >= v0 - e && v <= v1 + e;
  for (const cells of Object.values(table.plates)) for (const { to } of cells) {
    assert.ok(to.every(n => n >= 0 && n <= 1));
    assert.ok(!inside(table.white, to, .02), 'the white spot lies clear of every plate');
  }
  const maps = new Set();
  for (const id of GRID_FAMILIES) {
    const meshes = scene.getObjectByName(id).getObjectsByProperty('isMesh', true);
    for (const o of meshes) assert.equal(!!o.material.map, o.material.name === 'trim', id + ' ' + o.material.name);
    const trim = meshes.find(o => o.material.name === 'trim'), rear = meshes.find(o => o.material.name === 'rear_lens');
    maps.add(trim.material.map);
    const { position, uv, color } = trim.geometry.attributes, index = trim.geometry.index;
    const point = new Vector3(), ends = new Set(), cells = table.plates[id];
    let shown = 0;
    for (let i = 0; i < index.count; i += 3) {
      const corners = [0, 1, 2].map(k => index.getX(i + k));
      const uvs = corners.map(v => [uv.getX(v), uv.getY(v)]);
      const cell = cells.find(({ to }) => uvs.every(c => inside(c, to)));
      if (!cell) {
        for (const c of uvs) assert.ok(Math.hypot(c[0] - table.white[0], c[1] - table.white[1]) < 1e-4, id + ' trim away from a plate samples white');
        continue;
      }
      shown++;
      // (a plate shows its whole picture, not a sliver of it, in its own colours)
      assert.ok(Math.max(...uvs.map(c => c[0])) - Math.min(...uvs.map(c => c[0])) > .9 * (cell.to[2] - cell.to[0]), id + ' plate width');
      assert.ok(Math.max(...uvs.map(c => c[1])) - Math.min(...uvs.map(c => c[1])) > .9 * (cell.to[3] - cell.to[1]), id + ' plate height');
      for (const v of corners) {
        assert.deepEqual([color.getX(v), color.getY(v), color.getZ(v)], [1, 1, 1], id + ' plate colour');
        point.fromBufferAttribute(position, v).applyMatrix4(trim.matrixWorld);
        assert.ok(Math.abs(point.x) < .3 && point.y > .2 && point.y < 1.2, id + ' plate on the centre line');
        ends.add(Math.sign(point.z));
      }
    }
    assert.equal(shown, 2 * cells.length, id + ' plate triangles');
    const lamps = new Box3().setFromObject(rear, true);
    assert.ok(ends.has(Math.sign(lamps.min.z + lamps.max.z)), id + ' rear plate');
  }
  assert.equal(maps.size, 1, 'one plate sheet for the six starters');
  assert.equal([...maps][0].colorSpace, 'srgb');
});

test('a plate sheet that cannot be decoded leaves the starters whole, with plain plates', async t => {
  t.mock.method(globalThis, 'createImageBitmap', async () => { throw Error('no picture'); });
  t.mock.method(console, 'error', () => {});
  const bytes = await gridFleetBytes(source);
  const { scene } = await createTileLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '');
  for (const id of GRID_FAMILIES) {
    const meshes = scene.getObjectByName(id).getObjectsByProperty('isMesh', true);
    assert.deepEqual(meshes.map(o => o.material.name).sort(), ['fleet_glass', 'paint', 'rear_lens', 'trim'], id);
    const trim = meshes.find(o => o.material.name === 'trim');
    assert.equal(trim.material.map, null, id);
    assert.ok(trim.material.vertexColors, id + ' keeps its trim colours');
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
