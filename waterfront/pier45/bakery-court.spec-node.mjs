import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import * as T from 'three';
import {meshGroundHeight,circleBlockedBand} from '../../src/sim/world.ts';
import {makeCar,sampleGround} from '../../src/sim/car.ts';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {createFamilyRideView} from '../any-car/index.js';
import {placeCabShadow} from '../cab-shadow.mjs';
import {restingSuspension} from '../suspension.mjs';
import {placeVehicle} from '../vehicle-ground.mjs';
import {prepareWorld} from '../world.mjs';
import {pointInRing} from '../marina-landmarks/geometry.js';
import {createParked} from '../parked.mjs';
import {vehicleCircles} from '../street-vehicles.mjs';
import {addBakeryCourt,bakeryDrawLift,bakeryParkedCars} from './bakery-court.js';
import {apron,patio,umbrellas,accessibleStalls,accessAisle} from './bakery-court-site.mjs';

const read=name=>readFileSync(new URL('../../public/tiles/sf/'+name,import.meta.url));
const json=name=>JSON.parse(read(name+'.json'));
const {world,route,roads}=prepareWorld(read('world.colliders.bin'),json('roads'),json('boundary'));
const court={...addBakeryCourt(new T.Scene(),world),parkedCars:bakeryParkedCars(world)};
const parked=createParked(world,roads,route,json('parking'));
const separated=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z)-a.r-b.r;
const fixtures=new Set(umbrellas.flatMap(([x,z])=>court.nearby({x,z})));
const courtCircles=court.parkedCars.flatMap(vehicleCircles);

test('18 measured occupied stalls are collision-free against the building, existing fleet, furniture and each other',()=>{
  assert.equal(court.parkedCars.length,18);
  const obstacles=[...fixtures,...parked.cars.flatMap(vehicleCircles)];
  for(const car of court.parkedCars){
    const {x,z,y}=car.state;
    assert.ok(pointInRing(x,z,apron));
    assert.ok(Math.abs(y-meshGroundHeight(world,x,z))<.06);
    const circles=vehicleCircles(car);
    for(const c of circles){
      assert.ok(!circleBlockedBand(world,c.x,c.z,c.r,y+.25,y+1.45),car.id+' outside the bakery');
      for(const other of obstacles)assert.ok(separated(c,other)>.04,car.id+' clears other obstacles');
    }
    obstacles.push(...circles);
  }
  parked.cars.push(...court.parkedCars);
  for(const v of court.parkedCars){
    assert.ok(parked.nearby(v.state).some(c=>c.body.key===v.id));
  }
});

test('the parked fleet stands on the measured apron and loses the lot lift outside it',()=>{
  const surface={deckAt:()=>null,drawLift:bakeryDrawLift,plane:c=>sampleGround(world,c.x,c.z,c.heading,c.y)};
  const lot=court.group.getObjectByName('Boudin north parking asphalt');
  const ray=new T.Raycaster(new T.Vector3(),new T.Vector3(0,-1,0)), pose=new T.Group();
  for (const {id,state,model} of court.parkedCars) {
    placeVehicle(pose,null,state,null,surface);
    pose.updateMatrixWorld();
    for (const {hub,radiusM} of Object.values(model.wheels)) {
      const p=new T.Vector3(...hub).applyMatrix4(pose.matrixWorld);
      ray.ray.origin.set(p.x,50,p.z);
      const hit=ray.intersectObject(lot)[0];
      assert.ok(hit && Math.abs(p.y-radiusM-hit.point.y)<.015,id);
    }
  }
  assert.equal(bakeryDrawLift(-1880,-1488),undefined,'outside the polygon in the street');
  assert.equal(bakeryDrawLift(0,0),undefined);
});

test('taking or leaving a bakery car keeps the same tires, driver and taxi shadow on the lot',async t=>{
  t.mock.method(GLTFLoader.prototype,'loadAsync',async()=>({scene:new T.Group()}));
  const {state,model}=court.parkedCars[0], {x,z,heading}=state;
  const surface={deckAt:()=>null,drawLift:bakeryDrawLift,plane:c=>sampleGround(world,c.x,c.z,c.heading,c.y)};
  const scene=new T.Scene(), view=await createFamilyRideView(scene,model,surface);
  const c=makeCar(x,z,heading,meshGroundHeight(world,x,z)), springs=restingSuspension();
  const expected=surface.plane(c).h+.043;
  view.update(c,springs);
  assert.equal(view.body.parent.position.y,expected,'driven family');
  view.update(c,null);
  assert.equal(view.body.parent.position.y,expected,'abandoned traffic car');
  const holder=new T.Group(), shadow=new T.Mesh();
  placeVehicle(holder,null,state,null,surface);
  assert.equal(holder.position.y,expected,'seated driver');
  placeVehicle(holder,null,c,springs,surface,.205);
  assert.equal(holder.position.y,expected,'taxi or sports car');
  placeCabShadow(shadow,holder,c,0,null,surface.deckAt,surface.drawLift);
  assert.equal(shadow.position.y,expected+.015);
  view.dispose();
});

test('all 20 roofs, tables and paired chairs fit the patio and leave the camera, aisle and accessible markings clear',()=>{
  assert.equal(umbrellas.length,20);assert.equal(fixtures.size,60);
  for(const [x,z,r] of umbrellas){
    assert.ok(court.nearby({x,z}).some(s=>s.x===x&&s.z===z&&s.r>.4));
    for(let i=0;i<16;i++)assert.ok(pointInRing(x+r*Math.cos(i*Math.PI/8),z+r*Math.sin(i*Math.PI/8),patio));
  }
  for(const obj of fixtures)assert.ok(pointInRing(obj.x,obj.z,patio));
  const paths=[...accessibleStalls, ...accessAisle, [-1873.646,-1484.764]];
  for(let x=-1906;x<=-1823;x+=.5)paths.push([x,-1477]);
  for(const [x,z] of paths){
    const point={x,z,r:.30};
    assert.ok(!circleBlockedBand(world,x,z,point.r,meshGroundHeight(world,x,z)+.2,meshGroundHeight(world,x,z)+1.65));
    for(const o of [...court.nearby(point),...courtCircles])assert.ok(separated(point,o)>0,'open at '+[x,z]);
  }
});

test('far patio retains the red roof silhouettes and replaces the close furniture batch',()=>{
  const lod=court.group.children.find(child=>child.isLOD),[near,far]=lod.levels;
  const triangles=level=>level.object.geometry.getAttribute('position').count/3;
  assert.ok(triangles(near)>5000&&triangles(far)<triangles(near)*.10);
  assert.ok(far.hysteresis>0);
  court.group.updateMatrixWorld(true);
  const camera=new T.PerspectiveCamera(50,1,.1,2500);
  for(const [distance,close] of [[5,true],[200,false],[173,false],[135,true]]){
    camera.position.copy(lod.position);camera.position.z+=distance;
    camera.updateMatrixWorld(true);lod.update(camera);
    assert.equal(near.object.visible,close);assert.equal(far.object.visible,!close);
  }
  for(const level of lod.levels){
    assert.ok(level.object.geometry.attributes.position.array.every(Number.isFinite));
    const ray=new T.Raycaster(),[x,z]=umbrellas[0],y=meshGroundHeight(world,x,z);
    for(const [offset,sign] of [[5,-1],[1,1]]){
      ray.set(new T.Vector3(x+.25,y+offset,z+.16),new T.Vector3(0,sign,0));
      const hits=ray.intersectObject(level.object);
      assert.ok(hits.some(h=>h.point.y>y+2.4&&h.point.y<y+2.8),'solid canopy from either side');
    }
  }
});
