// Behind the start menu the places round the start are built a piece at a time, with a pause between two pieces (load-time/early-game.mjs, start-queue.js here()).
// Then other work runs in between: a builder's lists are let go in the pause after its geometry (spent-lists.mjs), and the block at Third Street, which read
// them once more, stayed away. So each place is built here at once and with a pause after every piece: the same shapes, and no error.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import * as T from 'three';
import { prepareWorld } from '../world.mjs';
import { meshGroundHeight } from '../../src/sim/world.ts';

const read = (file) => readFileSync(new URL('../../public/tiles/sf/' + file, import.meta.url)), json = (file) => JSON.parse(read(file));
const { world, roads } = prepareWorld(read('world.colliders.bin'), json('roads.json'), json('boundary.json'));
const ground = (x, z) => meshGroundHeight(world, x, z), waterY = -0.35, quality = 'high', shadows = true;

const places = [
  ['marina-houses/index.js', 'marinaHousesSteps', (steps, scene) => steps(scene, world, { quality })],
  ['prado-frontages/index.js', 'pradoFrontagesSteps', (steps, scene) => steps(scene, world, { quality })],
  ['crissy-buildings/index.js', 'crissyBuildingsSteps', (steps, scene) => steps(scene, world, { quality })],
  ['real-halls/index.js', 'pier70Steps', (steps, scene) => steps(scene, world, { quality })],
  ['real-halls/index.js', 'japanCenterSteps', (steps, scene) => steps(scene, world, { quality })],
  ['lombard/index.js', 'lombardSteps', (steps, scene) => steps(scene, world, { quality, ground })],
  ['chestnut-steps/index.js', 'chestnutStepsSteps', (steps, scene) => steps(scene, world, { quality, ground })],
  ['presidio-heights/index.js', 'presidioTerraceSteps', (steps, scene) => steps(scene, { quality, ground })],
  ['soma-streets/museum-parc.js', 'museumParcSteps', (steps, scene) => steps(scene, world, { x: -3500, z: 3000 })],
  ['public-art/index.js', 'publicArtSteps', (steps, scene) => steps(scene, { world, quality, shadows, loopGround: ground })],
  ['marine-drive/west-bluff.js', 'westBluffSteps', (steps, scene) => steps(scene, ground)],
  ['street-fixes/great-highway-view.js', 'greatHighwaySteps', (steps, scene) => steps(scene, world, { quality })],
  ['highway/view.js', 'highwaySteps', (steps, scene) => steps(scene, world, { asphalt: new T.MeshStandardMaterial(), shadows, low: false })],
  ['harbor/index.js', 'harborSteps', (steps, scene) => steps(scene, { world, ground, roads, waterY, quality })],
];

/** What stands in the scene: every shape, where it stands, and its picture's name. */
function shapes(scene) {
  const hash = createHash('sha256'), bytes = (array) => new Uint8Array(array.buffer, array.byteOffset, array.byteLength);
  let meshes = 0;
  scene.updateMatrixWorld(true);
  scene.traverse((o) => {
    hash.update([o.type, o.name, o.visible, o.count ?? ''].join('|')).update(new Float64Array(o.matrixWorld.elements));
    if (!o.geometry) return;
    meshes++;
    for (const [name, attribute] of Object.entries(o.geometry.attributes)) hash.update(name).update(bytes(attribute.array));
    if (o.geometry.index) hash.update(bytes(o.geometry.index.array));
    if (o.isInstancedMesh) hash.update(bytes(o.instanceMatrix.array));
    for (const material of [o.material].flat()) hash.update(material.type + material.name);
  });
  return { meshes, hash: hash.digest('hex') };
}

for (const [file, name, call] of places) test(`${name}: the same with a pause after every piece`, async () => {
  const part = (await import('../' + file))[name], built = [];
  for (const pause of [() => undefined, () => new Promise((go) => setImmediate(go))]) {
    const scene = new T.Scene(), steps = call(part, scene);
    let pieces = 1;
    while (!steps.next().done) { pieces++; await pause(); }
    built.push(shapes(scene));
    assert.ok(pieces > 1, `${name} has pieces`);
  }
  assert.ok(built[0].meshes > 0);
  assert.deepEqual(built[1], built[0]);
});
