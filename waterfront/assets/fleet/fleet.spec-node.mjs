import { BOARDS_M } from '../../car-finish/car-number.mjs'; // (the file holds the boards; most wagons hide them)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { electricVehicles, streetVehicles } from '../../street-vehicles.mjs';
import { refineFamily } from '../../taxi-lighting/fleet.js';
import { relens } from '../../taxi-lighting/lens.js';

// The fleet GLBs carry textures and Node has no image decoder: each image becomes a 1x1 stub.
// Geometry, nodes, materials and extras load as in the browser.
globalThis.self ??= globalThis;
globalThis.createImageBitmap ??= async () => ({ width: 1, height: 1, close() {} });

const assets = new URL('../../../public/models/waterfront-fleet/',import.meta.url);
for (const spec of [...streetVehicles, ...electricVehicles]) test(`${spec.id}: export fits the street model and supports source sharing and lamp clones`,async() => {
  const bytes=fs.readFileSync(new URL(spec.id+'.glb',assets));
  const gltf=await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength),'');
  const root=gltf.scene.getObjectByName(spec.id);
  assert.equal(root.userData.authored,true);
  const b=new T.Box3().setFromObject(root);
  assert.ok(Math.abs(b.min.y)<.002 && Math.abs(b.max.y-spec.heightM-(spec.id==='surf-wagon'?BOARDS_M:0))<.01);
  assert.ok(Math.abs(b.max.x-b.min.x-spec.totalWidthM)<.085);
  assert.ok(b.max.z-b.min.z<=spec.lengthM+.001 && b.max.z-b.min.z>spec.lengthM-.022);
  let triangles=0;
  root.traverse(o=>{
    if(o.isMesh) triangles+=(o.geometry.index?.count??o.geometry.attributes.position.count)/3;
  });
  assert.ok(triangles<7000);
  for (const [name,{hub}] of Object.entries(spec.wheels)) assert.deepEqual(root.getObjectByName(name).position.toArray(),hub);
  const lamps=refineFamily(root,spec);
  assert.equal(lamps.head.length,2);
  assert.equal(lamps.tail.length,2);
  const glass=root.getObjectByName('body_glass').material;
  assert.equal(glass.userData.fcRole,'glass');
  assert.equal(glass.transparent,true);
  assert.ok(glass.opacity>0 && glass.opacity<1);
  const tail=root.getObjectByName('body_light_taillight');
  const clone=root.clone(true).getObjectByName('body_light_taillight');
  assert.equal(clone.geometry,tail.geometry);
  const moving=clone.material.clone();
  assert.ok(relens(moving));
  moving.emissiveIntensity=1;
  assert.equal(tail.material.emissiveIntensity,0);
  const parked=new T.InstancedMesh(tail.geometry,tail.material,4);
  assert.equal(parked.material,tail.material);
});

test('curb batching preserves the two-tone canopy, grille and machined wheel finishes', async () => {
  const { mergeFleetModel } = await import('../../street-life/real-cars.js');
  const load = async (suffix) => {
    const bytes = fs.readFileSync(new URL('utility-suv' + suffix + '.glb', assets));
    const gltf = await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '');
    return gltf.scene.getObjectByName('utility-suv');
  };
  const [near, mid] = await Promise.all([load('.lod0'), load('')]);
  for (const root of [near, mid]) {
    const { parts } = mergeFleetModel(root, near);
    assert.equal(parts.length, 4, 'one draw per shared finish');
    for (const key of ['paint', 'lamps']) {
      const { material, geometry } = parts.find(p => p.key === key);
      const shades = geometry.attributes.color.array;
      assert.ok(material.vertexColors);
      assert.ok(shades.some(v => v < .04) && shades.some(v => v > .50), key + ' retains contrasting trim');
    }
  }
});

test('every middle body wears the near window frames, over the border of paint and glass', async () => {
  const { FOLLOWS } = await import('./window-frames.mjs');
  for (const id of Object.keys(FOLLOWS)) {
    const bytes = fs.readFileSync(new URL(id + '.glb', assets));
    const root = (await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '')).scene.children[0];
    assert.equal(root.userData.fcWindowFrames, true, id + ': run window-frames.mjs');
    root.updateMatrixWorld(true);
    // Look at the top of the windscreen along its width: just outside the glass there is black trim, never paint.
    const trim = root.getObjectByName('body_lamp_cover'), glass = root.getObjectByName('body_glass');
    const paint = root.getObjectByName('body_paint'), ray = new T.Raycaster();
    for (const mesh of [trim, glass, paint]) mesh.material.side = T.DoubleSide;
    for (const x of [-0.3, -0.1, 0.1, 0.3]) {
      const seen = [];
      for (let y = 0.9; y < 2.4; y += 0.005) {
        ray.set(new T.Vector3(x, y + 1.6, -5), new T.Vector3(0, -0.35, 1).normalize()); // from above, as the game's camera does
        const name = ray.intersectObjects([trim, glass, paint])[0]?.object.name ?? '';
        if (name !== seen.at(-1)) seen.push(name);
      }
      const top = seen.indexOf('body_glass');
      assert.ok(top >= 0, id + ' shows its windscreen');
      assert.equal(seen[top + 1], 'body_lamp_cover', id + ' at x ' + x + ': ' + seen.join(' > '));
    }
  }
});
