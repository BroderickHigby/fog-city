// With a door open the supercar's floor looked like a hole with the road under it (issue "The supercar's floor").
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as T from 'three';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import { FLOOR, floorMats } from './floor-mats.js';

await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
const doc = await io.readBinary(new Uint8Array(fs.readFileSync(new URL('../assets/cab/foschia-spider.glb', import.meta.url))));
const shell = new T.Group();
for (const node of doc.getRoot().listNodes()) {
  if (!node.getMesh() || /door|wheel/.test(node.getName())) continue;
  for (const prim of node.getMesh().listPrimitives()) {
    const p = prim.getAttribute('POSITION'), at = [], g = new T.BufferGeometry();
    for (let i = 0; i < p.getCount(); i++) at.push(...p.getElement(i, []));
    g.setAttribute('position', new T.Float32BufferAttribute(at, 3)).setIndex([...prim.getIndices().getArray()]);
    const mesh = new T.Mesh(g, new T.MeshBasicMaterial({ side: T.DoubleSide }));
    mesh.applyMatrix4(new T.Matrix4().fromArray(node.getWorldMatrix()));
    shell.add(mesh);
  }
}
shell.updateMatrixWorld(true);
const down = new T.Raycaster(), way = new T.Vector3(0, -1, 0);
const top = (what, x, z, from) => { down.set(new T.Vector3(x, from, z), way); return down.intersectObject(what, true)[0]?.point.y; };

test('the supercar has a closed floor on both sides, from door to door, and the carpet lies on it', () => {
  assert.match(fs.readFileSync(new URL('../vehicle.js', import.meta.url), 'utf8'), /'foschia-spider': \{[^}]*?name[\s\S]*?floor: true/);
  const mats = floorMats();
  mats.updateMatrixWorld(true);
  for (const side of [-1, 1]) for (let x = .16; x <= .72; x += .08) for (let z = -.8; z <= -.2; z += .1) {
    const floor = top(shell, side * x, z, .25);
    assert.ok(floor > .07 && floor < .2, `floor at ${side * x}, ${z}: ${floor}`);
    if (x > FLOOR.carpet[0] - .02 || z < -.72) continue; // (the sill; and under the dash the floor rises at the wheel, in the dark)
    const carpet = top(mats, side * x, z, .25);
    assert.ok(carpet > floor && carpet < floor + .03, `carpet at ${side * x}, ${z}: ${carpet} over ${floor}`);
  }
});

test('one small mesh: one draw, no picture, dark pile inside a light edge', () => {
  const mats = floorMats(), color = mats.geometry.attributes.color;
  assert.ok(mats.geometry.index.count / 3 <= 60);
  assert.equal(mats.material.map, null);
  const light = [];
  for (let i = 0; i < color.count; i++) light.push(color.getX(i) + color.getY(i) + color.getZ(i));
  assert.ok(Math.max(...light) > 15 * Math.min(...light));
});
