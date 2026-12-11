import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Raycaster, Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { addFerryHall } from './ferry-hall.js';

test('the shipped Ferry Building has a clear central aisle and two visible market counters', async t => {
  // Decode the real positions, indices and material names. Node only needs a
  // placeholder for embedded bitmaps to trace rays through the opaque meshes.
  const previous = {self: globalThis.self, createImageBitmap: globalThis.createImageBitmap};
  globalThis.self = globalThis;
  globalThis.createImageBitmap = async () => ({ width: 1, height: 1 });
  t.after(() => {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete globalThis[key];
      else globalThis[key] = value;
    }
  });
  const data = await readFile(new URL('../../public/models/ferry-building.glb', import.meta.url));
  const { scene } = await new GLTFLoader().parseAsync(data.buffer.slice(data.byteOffset, data.byteOffset + data.length), '');
  const root = scene.children[0];
  root.position.y -= root.userData.fcPlacementDatumM;
  const building = scene.clone();
  addFerryHall(scene);
  scene.updateMatrixWorld(true);
  building.updateMatrixWorld(true);
  const ray = new Raycaster();
  const first = model => ray.intersectObject(model)[0];
  ray.set(new Vector3(0,1.1,-7),new Vector3(0,0,1));
  assert.ok(first(building).point.z < 1.68, 'shared prototype still has its centre stile');
  for (const x of [-1,0,1]) for (const y of [.5,1.1,1.8,2.2]) {
    ray.set(new Vector3(x,y,-7), new Vector3(0,0,1));
    const stop = first(scene).point.z;
    assert.ok(stop > 11.3 && stop <= 11.68, 'sight line ends at the timber rear wall');
  }
  for (const side of [-1,1]) {
    ray.set(new Vector3(0,1.16,6.5),new Vector3(side,0,0));
    assert.ok(Math.abs(first(scene).distance - 2.65) < .001);
  }
});
