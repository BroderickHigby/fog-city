import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {Group,Mesh,MeshBasicMaterial,DoubleSide,Raycaster,Vector3} from 'three';
import {createTileLoader} from '../../src/render/gltf-loader.ts';
import {createSharedMaterials} from '../../src/render/materials.ts';
import {createNightMaterials} from '../../src/render/props.ts';
import {TileStreamer} from '../../src/render/tile-streamer.ts';
import {meshGroundHeight,surfaceHeight,nearbyBuildings} from '../../src/sim/world.ts';
import {makeFoot,stepFoot} from '../../src/sim/foot.ts';
import {prepareWorld} from '../world.mjs';
import {createPierWingTile} from './pier-wing-tile.mjs';
import {createCanneryNorth} from './cannery-north.js';
import {cannery as s,canneryCut,canneryRelief,canneryXY,canneryLocal,canneryWorld} from './cannery-north-site.mjs';
const glassD=s.shop[2],doorD=s.entry[2];
const read=n=>readFileSync(new URL('../../public/tiles/sf/'+n,import.meta.url));
const tile=JSON.parse(read(s.tile+'.collider.json')),rec=tile.buildings.find(b=>b.id===s.building),manifest=JSON.parse(read('manifest.json')).tiles.find(x=>x.id===s.tile);
const {world}=prepareWorld(read('world.colliders.bin'),JSON.parse(read('roads.json')),JSON.parse(read('boundary.json')));
const grade=(x,z)=>meshGroundHeight(world,x,z),into=new Vector3(s.axis[1],0,-s.axis[0]);
const check=(a,b,tol,label)=>assert.ok(Math.abs(a-b)<tol,label+': '+a+' vs '+b);
const p=(u,y,d)=>{const [x,z]=canneryXY(u,d);return new Vector3(x,y,z);};
for(const packed of [true,false])test((packed?'packed':'fallback')+' mounts the Cannery pavilion, upper oriels and its closed street openings; keeps the other municipal hosts and both public neighbors',async()=>{
 const bytes=read(s.tile+'.glb'),root=new Group();
 const layer=createPierWingTile(()=>createCanneryNorth(grade),{planCut:canneryCut,deferCut:true,mountRelief:canneryRelief});
 let mounts=0,neighborCount=0;const preimages=[];
 const stream=new TileStreamer({parent:root,materials:createSharedMaterials(),night:createNightMaterials(),manifest:{world:'sf',tiles:[packed?manifest:{...manifest,glb:null}]},base:'/',ground:grade,roads:null,colliders:new Map([[s.tile,tile]]),radius:100,glbRetryMs:0,
   loadGltf:()=>createTileLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength),''),
   prepareBuildingGeometry(id,geo,matrix,group){
     if(!geo.userData.fcBuildings?.some(([k])=>k===s.building))return;
     const ranges=geo.userData.fcBuildings.map(([k,i,count])=>[k,i,count,Array.from(geo.index.array.slice(i,i+count))]);
     layer.prepare(id,geo,matrix,group);preimages.push({geo,ranges});
   },onReady(group){
     layer.mount(group);
     for(const {geo,ranges} of preimages){
     for(const [k,,,indices]of ranges){if(k===s.building)continue;const [,i,n]=geo.userData.fcBuildings.find(([key])=>key===k);assert.deepEqual(Array.from(geo.index.array.slice(i,i+n)),indices);neighborCount++;}
     }
     root.updateWorldMatrix(true,true);const gate=group.getObjectByName('Cannery Jefferson pavilion');assert.ok(gate);assert.ok(neighborCount>6);
     const visible=hit=>{for(let n=hit.object;n;n=n.parent)if(!n.visible)return false;return true;};
     const ray=(u,y,d,dir)=>new Raycaster(p(u,y,d),dir,.001,28).intersectObject(root,true).find(visible);
     for(const [u,d]of [[2.23,glassD],[4.9,glassD],[7.73,s.case[2]],[11.07,doorD],[12.19,doorD],[21.65,s.case[2]]]){
       const h=ray(u,4.92,-2,into);assert.match(h.object.name,/recessed glazing/);check(h.distance,2+d,.025,'actual aperture');
     }
     for(const u of [24.55,31.65,38.62,45.60,47.42]){
       const h=ray(u,5.32,-2,into);assert.equal(h.object.name,'buildings');check(h.distance,2,.025,'preserved neighbor');
     }
     for(const [u,d,y]of [[2.44,.18,s.roof],[11.74,.24,s.roof],[16.4,.28,s.roof],[12.14,.91,s.roof],[31.3,2.12,s.roof],[47.3,1.52,s.roof],[5.25,.10,21.77],[17.12,.10,21.77],[2.15,-.43,s.orielTop],[9.42,-.41,s.orielTop],[21.2,-.42,s.orielTop]]){
       const h=ray(u,24,d,new Vector3(0,-1,0));assert.ok(h);check(h.point.y,y,.022,'roof '+[u,d]);check(surfaceHeight(world,...canneryXY(u,d),y+.07),y,.022,'roof support');
     }
     const arch=ray(16.27,5.22,-2,into);assert.match(arch.object.name,/shop fittings/);check(arch.distance,2+s.arch[2],.025,'arched leaf');
     let enclosed=0;
     for(const [u,d] of [[2.21,glassD],[4.7,glassD],[7.69,s.case[2]],[11.22,doorD],[12.1,doorD],[21.67,s.case[2]]]){
       for(const height of [4.24,4.71,5.1,5.64,6.26]){
         const start=p(u,5.12,-8.4),direction=p(u,height,d).sub(start).normalize();
         const hits=new Raycaster(start,direction,.002,32).intersectObject(root,true).filter(visible);
         const glass=hits.find(h=>h.object.name.includes('recessed glazing'));if(!glass)continue;
         const interior=hits.find(h=>!h.object.material.transparent&&h.distance>glass.distance+.014);
         assert.ok(interior?.object.name.startsWith('Cannery Jefferson'));enclosed++;
       }
     }
     assert.ok(enclosed>=15);
     layer.setNight(1);assert.ok(gate.getObjectByName('Cannery Jefferson occupied rooms').material.emissiveIntensity>3);
     layer.unload(group);mounts++;
   }});
 try{
   for(let i=0;i<6000&&!mounts;i++){stream.update(...canneryXY(11.9,0),4);await new Promise(r=>setTimeout(r,3));}
   assert.equal(mounts,1);
 }finally{stream.dispose();}
});
test('held movement stops at the recessed doors, arched leaf and original neighboring sidewalk wall',()=>{
 assert.equal(canneryWorld(world),world);
 for(const [u,depth]of [[.8,0],[2.48,glassD],[4.6,glassD],[7.9,0],[11.17,doorD],[12.11,doorD],[16.30,s.arch[2]],[19.03,0],[27.6,0]]){
   const [x,z]=canneryXY(u,-4);let f=makeFoot(x,grade(x,z),z,Math.atan2(into.x,-into.z));
   for(let i=0;i<190;i++)f=stepFoot(world,f,{throttle:1,steer:0,brake:0,actions:0},[],[]);
   check(canneryLocal(f.x,f.z)[1],depth-.35,.045,'held station '+u);
   check(f.y,grade(f.x,f.z),.025,'public approach grade');
 }
});
test('standing matches the retained roof over street recesses, all projecting oriels and the two raised caps',()=>{
 for(const [u,d,y]of [[2.15,.15,s.roof],[11.8,.14,s.roof],[16.3,.64,s.roof],[20,.18,s.roof],[25,.18,s.roof],[2.15,-.43,s.orielTop],[9.4,-.40,s.orielTop],[21.2,-.40,s.orielTop],[5.25,.10,21.77],[17.12,.10,21.77]]){
   const [x,z]=canneryXY(u,d),height=y??grade(x,z);let f=makeFoot(x,24,z,0);
   for(let i=0;i<340;i++)f=stepFoot(world,f,{throttle:0,steer:0,brake:0,actions:0},[],[]);
   check(f.y,height,.035,'standing '+[u,d]);
 }
});
