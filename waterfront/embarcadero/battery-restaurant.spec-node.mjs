import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {Vector3,Raycaster} from 'three';
import {makeFoot,stepFoot} from '../../src/sim/foot.ts';
import {circleBlockedBand,meshGroundHeight,surfaceHeight,pointInPolygon} from '../../src/sim/world.ts';
import {prepareWorld} from '../world.mjs';
import {createBatteryRestaurant} from './battery-restaurant.js';
import {axis,point,local,entry,addBatteryRestaurant,restaurantTile,mainY,awningY,shell,roofPlant} from './battery-restaurant-site.mjs';
const read=n=>readFileSync(new URL('../../public/tiles/sf/'+n,import.meta.url));
const {world}=prepareWorld(read('world.colliders.bin'),JSON.parse(read('roads.json')),JSON.parse(read('boundary.json')));
const ground=(x,z)=>meshGroundHeight(world,x,z);
const building=createBatteryRestaurant(ground);building.updateWorldMatrix(true,true);
const near=building.levels[0].object,down=new Vector3(0,-1,0),into=new Vector3(axis[1],0,-axis[0]);
const approx=(a,b,t,label)=>assert.ok(Math.abs(a-b)<t,label+' '+a+' expected '+b);
const ray=(u,d,y,dir)=>{const [x,z]=point(u,d);return new Raycaster(new Vector3(x,y,z),dir).intersectObject(near,true)[0];};
test('the restaurant adds a new solid to its own municipal tile and preserves all existing records',()=>{
 const other={tileId:'t-2_-3',buildings:[]};assert.equal(addBatteryRestaurant(other),other);
 const record={id:'existing'},tile={tileId:restaurantTile,buildings:[record]},out=addBatteryRestaurant(tile);
 assert.equal(out.buildings[0],record);assert.equal(addBatteryRestaurant(out),out);assert.equal(tile.buildings.length,1);
 assert.ok(out.buildings.length>5);assert.ok(out.buildings.every(x=>x===record||x.footprint.length>=3));
});
test('the rendered roof, rounded north room, canopy and roof over the inset entrance catch a falling walker',()=>{
 for (const [u,d,Y]of [[-3.42,4.18,5.87],[.21,3.4,5.87],[4,3.45,7.11],[15.1,8.21,6.17],[21,4.7,mainY(4.7)],[14.65,.27,mainY(.27)],[14.65,.63,mainY(.63)],[13.76,.51,mainY(.51)],[3.72,-2.17,awningY(-2.17)],[20.1,-1.92,awningY(-1.92)],...roofPlant.map(([a,b,c,d,y])=>[(a+b)/2,(c+d)/2,y])]){
  const hit=ray(u,d,12,down);assert.ok(hit,'sky ray '+[u,d]);approx(hit.point.y,Y,.008,'render '+[u,d]);
  const [x,z]=point(u,d);approx(surfaceHeight(world,x,z,Y+.20),Y,.022,'queried '+[u,d]);
  let f=makeFoot(x,Y+1.5,z,0);
  for(let i=0;i<130;i++)f=stepFoot(world,f,{throttle:0,steer:0,brake:0,actions:0},[],[]);
  approx(f.y,Y,.043,'standing '+[u,d]); assert.ok(Math.hypot(f.x-x,f.z-z)<.07);
 }
});
test('walks under both shades, along the original pavement, to closed raised-sill banks and the covered doorway',()=>{
 for(const [u,target] of [[.8,0],[5.3,0],[10.6,0],[14.1,entry.depth],[14.9,entry.depth],[18.7,0],[22.3,0]]){
  const [x,z]=point(u,-4.3),direction=Math.atan2(into.x,-into.z);let f=makeFoot(x,ground(x,z),z,direction),largest=0;
  for(let i=0;i<240;i++){const y=f.y;f=stepFoot(world,f,{throttle:1,steer:0,brake:0,actions:0},[],[]);largest=Math.max(largest,Math.abs(f.y-y));}
  approx(local(f.x,f.z)[1],target-.35,.04,'walk depth '+u);approx(f.y,ground(f.x,f.z),.018,'unchanged ground');assert.ok(largest<.14);
  const inside=point(u,target+.21);assert.ok(circleBlockedBand(world,...inside,.16,3.75,5.0));
  if(!target&&u>2){const glass=ray(u,-3.50,4.82,into);assert.ok(glass,'glazing hit');approx(local(glass.point.x,glass.point.z)[1],.23,.025,'glass setback');}
 }
});
test('detail and shadow cost stay bounded and only occupied rooms brighten',()=>{
 building.userData.setNight(1);const glowing=near.children.filter(o=>o.material.emissiveIntensity>1&&o.material.emissive.getHex()!==0);
 assert.equal(glowing.length,1);assert.equal(near.children.filter(o=>o.castShadow).length,2);
 assert.equal(building.levels[1].distance,125);assert.equal(building.levels[1].object.children.length,1);assert.ok(near.children.length<=6);
 assert.ok(near.children.reduce((n,x)=>n+x.geometry.attributes.position.count/3,0)<4500);building.userData.setNight(0);
});
