import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PerspectiveCamera, Raycaster, Vector3 } from 'three';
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
  const hall = addFerryHall(scene);
  scene.updateMatrixWorld(true);
  building.updateMatrixWorld(true);
  const ray = new Raycaster();
  const first = model => ray.intersectObject(model)[0];
  ray.set(new Vector3(0,1.1,-7),new Vector3(0,0,1));
  assert.ok(first(building).point.z < 1.68, 'shared prototype still has its centre stile');
  for (const x of [-1,0,1]) for (const y of [.5,1.1,1.8,2.2]) {
    ray.set(new Vector3(x,y,-7), new Vector3(0,0,1));
    const stop = first(scene).point.z;
    assert.ok(stop >= 30.99 && stop < 34, 'sight line into the arcade z=' + stop);
  }
  for (const side of [-1,1]) {
    ray.set(new Vector3(0,1.16,6.5),new Vector3(side,0,0));
    assert.ok(Math.abs(first(scene).distance - 2.65) < .001);
    for (const z of [24,27,30]) {
      ray.set(new Vector3(0,1.65,z),new Vector3(side,0,0));
      assert.ok(Math.abs(first(scene).distance - 99.56) < .15,'uninterrupted view down both wings');
    }
  }
  const lod = hall.getObjectByName('Market arcade');
  const camera = new PerspectiveCamera();
  for(const [x,z,visible] of [[0,-150,false],[0,-22,true],[99,27,true]]) {
    camera.position.set(x,1.65,z);
    camera.updateMatrixWorld();
    lod.update(camera);
    assert.equal(lod.children[0].visible,visible);
  }
});

test('the gable, nave and fixtures follow the live city lighting through a weather change', async () => {
  const { Group, ShaderLib } = await import('three');
  const { fcUniforms } = await import('../../src/render/materials.ts');
  const { southGable } = await import('./ferry-gable.js');
  const hall = addFerryHall(new Group());
  const aisle = hall.getObjectByName('Market arcade').children[0];
  const surfaces = [southGable(), ...aisle.children];
  assert.equal(surfaces.length, 3);
  for (const {material} of surfaces) {
    const source = material.isMeshStandardMaterial ? ShaderLib.standard : ShaderLib.basic;
    const shader = {...source, uniforms:{}};
    material.onBeforeCompile(shader);
    // Retaining the uniform object lets the next frame see a new value
    // without rebuilding a material or reloading either landmark model.
    assert.equal(shader.uniforms.fcNight, fcUniforms.fcNight);
    assert.match(shader.fragmentShader, /uniform float fcNight;/);
    assert.ok(shader.fragmentShader.split('fcNight').length >= 3);
  }
});
