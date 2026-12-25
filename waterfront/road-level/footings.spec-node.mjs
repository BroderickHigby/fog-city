import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Vector3 } from 'three';
import { createTileLoader } from '../../src/render/gltf-loader.ts';
import { heightOnField } from '../../src/sim/world.ts';
import { lowerFootings } from './footings.mjs';
import { levelTile } from './index.mjs';

const read = name => readFileSync(new URL('../../public/tiles/sf/' + name, import.meta.url));
const run = steps => { for (;;) { const { done, value } = steps.next(); if (done) return value; } };

test('houses beside a cut street stand in the new ground, and their windows stay in place', async () => {
  const id = 't-14_9', bytes = read(id + '.glb'), shipped = JSON.parse(read(id + '.collider.json'));
  const field = levelTile(shipped).ground, height = (x, z) => heightOnField(field, x, z);
  const { scene } = await createTileLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '');
  scene.updateMatrixWorld(true);
  let mesh = null;
  scene.traverse(o => { if (o.isMesh && /building/i.test(o.name + o.material.name)) mesh = o; });
  assert.ok(mesh, 'the tile has houses');
  const position = mesh.geometry.getAttribute('position'), uv = mesh.geometry.getAttribute('uv'), p = new Vector3();
  const at = i => p.fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld);
  const feet = [], before = [];
  for (let i = 0; i < position.count; i++) { at(i); before.push([p.y, uv.getY(i)]); if (p.y <= heightOnField(shipped.ground, p.x, p.z) + .06) feet.push(i); }
  const hanging = () => feet.filter(i => { at(i); return p.y > height(p.x, p.z) + .02; }).length;
  const was = hanging();
  assert.ok(was > 20, 'the cut streets of this tile leave houses in the air: ' + was);
  const moved = run(lowerFootings(mesh.geometry, mesh.matrixWorld, field, height));
  assert.ok(moved >= was, moved + ' of ' + was);
  assert.equal(hanging(), 0);
  for (let i = 0; i < position.count; i++) {
    const drop = before[i][0] - at(i).y;
    assert.ok(drop > -.02, 'no wall goes up');
    assert.ok(Math.abs(before[i][1] - uv.getY(i) - drop) < .06, 'the windows keep their height');
  }
  assert.equal(run(lowerFootings(mesh.geometry, mesh.matrixWorld, shipped.ground, height)), 0, 'shipped ground needs nothing');
});
