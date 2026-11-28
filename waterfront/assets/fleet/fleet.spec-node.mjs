import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { streetVehicles as specs } from '../../street-vehicles.mjs';
import { refineFamily } from '../../taxi-lighting/fleet.js';
import { relens } from '../../taxi-lighting/lens.js';

// The fleet GLBs carry textures and Node has no image decoder: each image becomes a 1x1 stub.
// Geometry, nodes, materials and extras load as in the browser.
globalThis.self ??= globalThis;
globalThis.createImageBitmap ??= async () => ({ width: 1, height: 1, close() {} });

const assets = new URL('../../../public/models/waterfront-fleet/',import.meta.url);
for (const spec of specs) test(`${spec.id}: export fits the street model and supports source sharing and lamp clones`,async() => {
  const bytes=fs.readFileSync(new URL(spec.id+'.glb',assets));
  const gltf=await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength),'');
  const root=gltf.scene.getObjectByName(spec.id);
  assert.equal(root.userData.authored,true);
  const b=new T.Box3().setFromObject(root);
  assert.ok(Math.abs(b.min.y)<.002 && Math.abs(b.max.y-spec.heightM)<.01);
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
