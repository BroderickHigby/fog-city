import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import * as T from 'three';
import {toLocal} from '../../src/geo/project.ts';
import {meshGroundHeight,nearbyBuildings} from '../../src/sim/world.ts';
import {westPoint} from '../bay-bridge/bridge.js';
import {TOWER_STATIONS} from '../bay-bridge/towers.js';
import {prepareWorld} from '../world.mjs';
import {createAirTaxis} from './index.js';
import {lanes,flightPose} from './routes.js';

const read=name=>fs.readFileSync(new URL('../../public/tiles/sf/'+name,import.meta.url));
const json=name=>JSON.parse(read(name+'.json'));
const period=lane=>lane.points.length*lane.interval;
const at=(lane,t)=>flightPose(new T.Object3D(),lane,t);

test('each aircraft banks smoothly through its final turn and crosses the seam without jumping',()=>{
  for(const lane of lanes) {
    const t=period(lane),a=at(lane,0),b=at(lane,t);
    assert.ok(a.position.distanceTo(b.position)<1e-7);
    assert.ok(a.quaternion.angleTo(b.quaternion)<1e-6);
    for(let i=0;i<=t;i++){
      const now=at(lane,i),before=at(lane,i-.01),after=at(lane,i+.01);
      const velocity=after.position.sub(before.position).multiplyScalar(50);
      const nose=new T.Vector3(0,0,-1).applyQuaternion(now.quaternion);
      assert.ok(velocity.length()>30 && velocity.length()<72);
      assert.ok(nose.dot(velocity.normalize())>.99999);
      assert.ok(Math.abs(now.rotation.z)<Math.PI/10);
      assert.ok(before.quaternion.angleTo(after.quaternion)<.004);
    }
  }
});

test('all loops pass above the city and avoid the bridge towers and Sutro Tower',()=>{
  const {world}=prepareWorld(read('world.colliders.bin'),json('roads'),json('boundary'));
  const sutro=toLocal(37.7552,-122.4528);
  const towers=TOWER_STATIONS.map(s=>westPoint(s,160));
  const actor=new T.Object3D(), samples=[];
  for (const lane of lanes) {
    for (let i=0;i<period(lane)*4;i++) {
      const {x,y,z}=flightPose(actor,lane,i/4).position;
      const floor=meshGroundHeight(world,x,z);
      const roof=Math.max(floor,...nearbyBuildings(world,x,z,22).map(b=>b.topY));
      assert.ok(y>roof+30,lane.name+' altitude at '+i/4);
      assert.ok(Math.hypot(x-sutro.x,z-sutro.z)>175);
      for (const [tx,,tz] of towers) assert.ok(Math.hypot(x-tx,z-tz)>160);
      if(i%4===0)samples.push([x,z]);
    }
  }
  for(const district of json('districts').districts) {
    const points=district.polygons.flatMap(poly=>poly[0]);
    const mid=axis=>{
      const values=points.map(p=>p[axis]);
      return (Math.min(...values)+Math.max(...values))*.5;
    };
    const x=mid(0),z=mid(1);
    assert.ok(samples.some(([u,v])=>(x-u)**2+(z-v)**2<1350**2),district.name);
  }
});

test('entry flights are in view, distant batches go idle, and a clock seek restores the same transforms',()=>{
  for(const low of [false,true]) {
    const scene=new T.Scene(),update=createAirTaxis(scene,low);
    const fleet=scene.getObjectByName('Electric air taxis');
    const camera=new T.PerspectiveCamera(56,1440/860,.15,14000);
    for(const [lane,x,y,z,u,v,w] of [
      [lanes[0],87,5,155,77,3,143],
      [lanes[1],-10558,30,1845,-10458,30,1945],
    ]) {
      camera.position.set(x,y,z);camera.lookAt(u,v,w);camera.updateMatrixWorld();
      const p=at(lane,0).position, screen=p.clone().project(camera);
      assert.ok(Math.abs(screen.x)<1 && Math.abs(screen.y)<1 && screen.z<1);
      const visible=()=>fleet.children.filter(c=>c.visible);
      const snapshot=()=>visible().map(c=>Array.from(c.instanceMatrix.array.subarray(0,c.count*16)));
      update(0,camera);
      const first=snapshot();
      assert.ok(first.some(a=>Math.hypot(a[12]-p.x,a[13]-p.y,a[14]-p.z)<.01));
      assert.equal(visible().some(c=>c.material.transparent),!low);
      update(1,camera);
      assert.notDeepEqual(snapshot(),first);
      update(0,camera);
      assert.deepEqual(snapshot(),first);
      assert.ok(visible().length<=(low?3:6));
      for(const mesh of visible()) {
        assert.equal(mesh.isInstancedMesh,true);
        assert.ok(mesh.geometry.attributes.position.count/3<=(low?600:5200));
        for(const attribute of Object.values(mesh.geometry.attributes))assert.ok(attribute.array.every(Number.isFinite));
      }
      camera.position.set(25000,0,25000);
      update(10,camera);assert.equal(visible().length,0);
    }
  }
});
