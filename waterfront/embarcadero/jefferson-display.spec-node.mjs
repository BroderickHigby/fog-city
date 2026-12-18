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
import {createJeffersonDisplay} from './jefferson-display.js';
import {display as s,displayCut,displayRelief,displayXY,displayLocal,jeffersonDisplayWorld} from './jefferson-display-site.mjs';
const read=n=>readFileSync(new URL('../../public/tiles/sf/'+n,import.meta.url));
const tile=JSON.parse(read(s.tile+'.collider.json')),rec=tile.buildings.find(b=>b.id===s.building),manifest=JSON.parse(read('manifest.json')).tiles.find(x=>x.id===s.tile);
const {world}=prepareWorld(read('world.colliders.bin'),JSON.parse(read('roads.json')),JSON.parse(read('boundary.json')));
const grade=(x,z)=>meshGroundHeight(world,x,z),into=new Vector3(s.axis[1],0,-s.axis[0]);
const check=(a,b,tol,label)=>assert.ok(Math.abs(a-b)<tol,label+': '+a+' vs '+b);
const p=(u,y,d)=>{const [x,z]=displayXY(u,d);return new Vector3(x,y,z);};
for(const packed of [true,false])test((packed?'packed':'fallback')+' mounts three storefront bays under the retained municipal roof; keeps the other municipal hosts and both public neighbors',async()=>{
 const bytes=read(s.tile+'.glb'),root=new Group();
 const layer=createPierWingTile(()=>createJeffersonDisplay(grade),{planCut:displayCut,deferCut:true,mountRelief:displayRelief});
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
     root.updateWorldMatrix(true,true);const gate=group.getObjectByName('Jefferson candy display');assert.ok(gate);assert.ok(neighborCount>6);
     const visible=hit=>{for(let n=hit.object;n;n=n.parent)if(!n.visible)return false;return true;};
     const ray=(u,y,d,dir)=>new Raycaster(p(u,y,d),dir,.001,28).intersectObject(root,true).find(visible);
     for(const [u,d]of [[35.0,s.glassD],[36.3,s.glassD],[37.45,s.glassD],[39.8,s.doorD],[40.62,s.doorD],[43.7,s.glassD],[45.38,s.glassD]]){
       const h=ray(u,4.92,-2,into);assert.match(h.object.name,/recessed glazing/);check(h.distance,2+d,.025,'actual aperture');
     }
     for(const u of [5.1,17.65,31.65,33.62,46.62,49.42]){
       const h=ray(u,5.32,-2,into);assert.equal(h.object.name,'buildings');check(h.distance,2,.025,'preserved neighbor');
     }
     for(const [u,d,y]of [[36.43,.18,s.roof],[40.2,.14,s.roof],[40.22,.29,s.roof],[44.22,.15,s.roof],[40.2,2.1,s.roof],[31.3,2.12,s.roof],[47.3,1.52,s.roof]]){
       const h=ray(u,24,d,new Vector3(0,-1,0));assert.ok(h);check(h.point.y,y,.022,'roof '+[u,d]);check(surfaceHeight(world,...displayXY(u,d),y+.07),y,.022,'roof support');
     }
     // The clear original viewing angle must look into closed interior surfaces, even below the eye.
     for(const u of [35.03,36.32,37.44,39.8,40.6,43.73,45.38]){
       for(const h of [3.57,3.85,4.02,4.3,5.3,5.8]){
         const origin=p(u,5.076,-9.2),direction=p(u,h,u>39.426&&u<40.999?s.doorD:s.glassD).sub(origin).normalize();
         const hits=new Raycaster(origin,direction,.003,30).intersectObject(root,true).filter(visible);
         const glass=hits.find(x=>x.object.name.includes('recessed glazing'));
         if(!glass)continue;
         const back=hits.find(x=>!x.object.material.transparent&&x.distance>glass.distance+.016);
         assert.ok(back&&back.object.name.startsWith('Jefferson display'),'closed room behind '+[u,h]+' '+JSON.stringify(hits.slice(0,8).map(q=>[q.object.name,q.point.y,q.distance])));
       }
     }
     layer.setNight(1);assert.ok(gate.getObjectByName('Jefferson display illuminated retail shelves').material.emissiveIntensity>3);
     layer.unload(group);mounts++;
   }});
 try{
   for(let i=0;i<6000&&!mounts;i++){stream.update(...displayXY(40.2,0),4);await new Promise(r=>setTimeout(r,3));}
   assert.equal(mounts,1);
 }finally{stream.dispose();}
});
test('held movement stops at the recessed doors, signed display and original neighboring sidewalk wall',()=>{
 assert.equal(jeffersonDisplayWorld(world),world);
 for(const [u,depth]of [[22,0],[33.6,0],[35.28,s.glassD],[36.41,s.glassD],[38.256,0],[39.83,s.doorD],[40.62,s.doorD],[42.196,0],[44.45,s.glassD],[47.6,0]]){
   const [x,z]=displayXY(u,-4);let f=makeFoot(x,grade(x,z),z,Math.atan2(into.x,-into.z));
   for(let i=0;i<190;i++)f=stepFoot(world,f,{throttle:1,steer:0,brake:0,actions:0},[],[]);
   check(displayLocal(f.x,f.z)[1],depth-.35,.045,'held station '+u);
   check(f.y,grade(f.x,f.z),.025,'public approach grade');
 }
});
test('standing matches the retained roof over both front windows, both door leaves and adjacent stores',()=>{
 for(const [u,d,y]of [[33.32,.18,s.roof],[35.12,.15,s.roof],[37.9,.22,s.roof],[39.78,.17,s.roof],[40.61,.28,s.roof],[44.21,.20,s.roof],[47.30,.18,s.roof],[43.1,3.8,s.roof]]){
   const [x,z]=displayXY(u,d),height=y??grade(x,z);let f=makeFoot(x,24,z,0);
   for(let i=0;i<340;i++)f=stepFoot(world,f,{throttle:0,steer:0,brake:0,actions:0},[],[]);
   check(f.y,height,.035,'standing '+[u,d]);
 }
});
