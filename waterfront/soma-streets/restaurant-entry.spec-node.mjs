import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as T from 'three';
import { buildWorld, circleBlockedBand, meshGroundHeight } from '../../src/sim/world.ts';
import { makeFoot, stepFoot } from '../../src/sim/foot.ts';
import { correctSomaCollider, streetXZ, streetUV } from './grade.mjs';
import { addGoldenEye, addRestaurantDoors } from './golden-eye.js';
import { Builder } from '../south-waterfront/models.js';
import { floorY, frontV, restaurantDoors, restaurantFloor, restaurantFootWorld } from './restaurant-entry.mjs';

const source = JSON.parse(fs.readFileSync(new URL('../../public/tiles/sf/t-1_2.collider.json',import.meta.url)));
const driveWorld=buildWorld([correctSomaCollider(source)]);
const footWorld={...restaurantFootWorld(driveWorld),walkableGround:restaurantFloor};
const blocked=(world,u,v)=>circleBlockedBand(world,...streetXZ(u,v),.31,floorY+.1,floorY+1.75);

test('all three street doors admit a pedestrian and swing shut after exit',()=>{
  for(const [bank,centre] of restaurantDoors.entries()) {
    const scene=new T.Scene(), doors=addRestaurantDoors(scene);
    const u=centre;
    const [x,z]=streetXZ(u,frontV-3.5), [tx,tz]=streetXZ(u,frontV+1.65);
    let feet=makeFoot(x,meshGroundHeight(footWorld,x,z),z,Math.atan2(tx-x,z-tz));
    assert.equal(blocked(driveWorld,u,frontV+1),true);
    assert.equal(blocked(footWorld,u,frontV+1),false);
    const group=scene.getObjectByName('Gilded Gull Social · entrance doors');
    for(const target of [frontV+1.6,frontV-3.5]) {
      const inside=target>frontV;
      if(!inside)feet={...feet,heading:feet.heading+Math.PI};
      let reached=false;
      for(let i=0;i<380;i++) {
        doors.step(1/60,[feet]);
        feet=stepFoot(footWorld,feet,{throttle:.52,steer:0,brake:0,actions:0},[],doors.nearby(feet),restaurantFloor);
        const [,v]=streetUV(feet.x,feet.z);
        if(inside?v>=target:v<=target){reached=true;break;}
      }
      assert.ok(reached,'bank '+bank+' failed at '+streetUV(feet.x,feet.z));
      if(inside) {
        assert.ok(Math.abs(group.children[bank*2].rotation.y)>1.4);
        assert.ok(Math.abs(feet.y-floorY)<.012);
      }
    }
    for(let i=0;i<240;i++)doors.step(1/60,[feet]);
    assert.ok(group.children.every(p=>Math.abs(p.rotation.y)<1e-6));
  }
  assert.ok(blocked(footWorld,55,frontV),'the adjacent window remains solid');
  assert.ok(blocked(footWorld,45.7,16.6),'the rear wall remains solid');
  assert.ok(blocked(footWorld,53.4,14.5),'an occupied dining table blocks passage');
});


test('the rendered dining floor supports the feet at each street door', () => {
  const shell = new Builder();
  addGoldenEye(new T.Group(), shell);
  const mesh = new T.Mesh(shell.geometry(), new T.MeshBasicMaterial({side:T.DoubleSide}));
  for (const u of restaurantDoors) {
    const [x,z] = streetXZ(u,frontV+1.6);
    const ray = new T.Raycaster(new T.Vector3(x,floorY+.35,z),new T.Vector3(0,-1,0),0,.6);
    const [hit] = ray.intersectObject(mesh);
    assert.ok(hit && Math.abs(hit.point.y-restaurantFloor(x,z))<.001);
  }
});
