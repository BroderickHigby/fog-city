import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import * as THREE from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {MeshoptDecoder} from 'three/addons/libs/meshopt_decoder.module.js';
import {buildWorld,meshGroundHeight} from '../../../src/sim/world.ts';
import {makeFoot,stepFoot} from '../../../src/sim/foot.ts';
import {coffeeFloor,coffeeFootWorld} from './entry.mjs';
import {openCoffeeFloor} from './floor-ground.js';
import {cafe,coffeeRoom,elevation,grade,replaceMiraSite,roomCoordinates,towerRing} from './site.mjs';

const tile=new URL('../../../public/tiles/sf/',import.meta.url);
const edge=elevation(towerRing[0],towerRing[1]);
const oak=grade+coffeeRoom.floor;
const ray=new THREE.Raycaster(new THREE.Vector3(),new THREE.Vector3(0,-1,0));

test('cut the native graded surface at the café walls, keeping the street and adjacent parcels at their original heights',async()=>{
  const data=fs.readFileSync(new URL('t0_1.glb',tile));
  const {scene}=await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(data.buffer.slice(data.byteOffset,data.byteOffset+data.byteLength),'');
  scene.updateMatrixWorld(true);
  const mesh=scene.getObjectByName('ground');
  assert.ok(mesh?.isMesh);
  function sample(u,d) {
    const [x,,z]=edge.point(u,0,d);
    ray.ray.origin.set(x,20,z);return ray.intersectObject(mesh,false)[0]?.point.y;
  }
  const inside=[],outside=[];
  for(let u=cafe.from+.125;u<cafe.to;u+=.5)
    for(let d=coffeeRoom.back+.12;d<coffeeRoom.front;d+=.32)inside.push([u,d]);
  for(let u=cafe.from-1;u<=cafe.to+1;u+=.65)
    for(const d of [.05,.4,1.1,2.5,coffeeRoom.back-.03])outside.push([u,d]);
  for(let d=coffeeRoom.back+.1;d<coffeeRoom.front;d+=.5)
    for(const u of [cafe.from-.015,cafe.to+.015])outside.push([u,d]);
  const old=outside.map(([u,d])=>sample(u,d));
  assert.ok(inside.some(([u,d])=>sample(u,d)>oak+.03),'native grade reproduced the gray wedge');
  openCoffeeFloor(mesh.geometry,mesh.matrixWorld);
  assert.ok(inside.every(([u,d])=>sample(u,d)===undefined));
  outside.forEach(([u,d],i)=>assert.ok(Math.abs(sample(u,d)-old[i])<.0001,'exterior grade '+u+','+d));
  for(const a of Object.values(mesh.geometry.attributes))assert.equal(a.count,mesh.geometry.attributes.position.count);
});

test('actual pedestrian feet follow the level oak through both open door leaves and around the counter',()=>{
  const raw=JSON.parse(fs.readFileSync(new URL('t0_1.collider.json',tile)));
  const drive=buildWorld([replaceMiraSite(raw)]);
  const world={...coffeeFootWorld(drive),walkableGround:coffeeFloor};
  for(const offset of [-.36,.36]) {
    const u=cafe.door+offset;
    const [x,,z]=edge.point(u,0,1.45);
    let foot=makeFoot(x,meshGroundHeight(world,x,z),z,0);
    let insideSteps=0,largestStep=0;
    for(const [nextU,nextD] of [[u,-1.55],[21.3,-1.55],[21.3,-5.1],[21.3,-1.55],[u,-1.55],[u,1.45]]) {
      const [goalX,,goalZ]=edge.point(nextU,0,nextD);
      foot.heading=Math.atan2(goalX-foot.x,foot.z-goalZ);
      for(let steps=0;steps<250 && Math.hypot(goalX-foot.x,goalZ-foot.z)>.09;steps++){
        const previous=foot.y;
        foot=stepFoot(world,foot,{throttle:.5,steer:0,brake:0,actions:0},[],[],coffeeFloor);
        largestStep=Math.max(largestStep,Math.abs(foot.y-previous));
        if(roomCoordinates(foot.x,foot.z).d<coffeeRoom.front-.015){insideSteps++;assert.ok(Math.abs(foot.y-oak)<.001);}
      }
      assert.ok(Math.hypot(goalX-foot.x,goalZ-foot.z)<.1,'clear walked path to '+nextU+','+nextD);
    }
    assert.ok(insideSteps>150);
    assert.ok(largestStep<.04,'smooth threshold, largest transition '+largestStep);
  }
});
