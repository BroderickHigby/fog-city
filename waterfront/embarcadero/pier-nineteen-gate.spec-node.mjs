import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {Group,PerspectiveCamera,Raycaster,Vector2,Vector3} from 'three';
import {createTileLoader} from '../../src/render/gltf-loader.ts';
import {createSharedMaterials} from '../../src/render/materials.ts';
import {createNightMaterials} from '../../src/render/props.ts';
import {TileStreamer} from '../../src/render/tile-streamer.ts';
import {makeFoot,stepFoot} from '../../src/sim/foot.ts';
import {meshGroundHeight,surfaceHeight} from '../../src/sim/world.ts';
import {prepareWorld} from '../world.mjs';
import {createPierWingTile} from './pier-wing-tile.mjs';
import {P19 as P,local19,pier19,pier19Cut,pier19Relief,pier19FootWorld} from './pier-nineteen-south-site.mjs';
import {createPierNineteenSouth} from './pier-nineteen-south.js';
import {arch19 as s,facadeDepth,gateDepth,archRoof,aisleY,archCrest,archCut,archRelief,pier19ArchFootWorld,pier19ArchFloor} from './pier-nineteen-gate-site.mjs';
import {createPierNineteenGate} from './pier-nineteen-gate.js';
const read=n=>readFileSync(new URL('../../public/tiles/sf/'+n,import.meta.url));
const manifest=JSON.parse(read('manifest.json')).tiles.find(t=>t.id===s.tile),collider=JSON.parse(read(s.tile+'.collider.json'));
const down=new Vector3(0,-1,0),inside=new Vector3(s.axis[1],0,-s.axis[0]);
const close=(a,b,t=.026,tag='')=>assert.ok(Math.abs(a-b)<=t,tag+' '+a+' vs '+b);
const world=()=>prepareWorld(read('world.colliders.bin'),JSON.parse(read('roads.json')),JSON.parse(read('boundary.json'))).world;
for(const packed of [true,false])test((packed?'packed':'fallback')+' pierces the municipal gateway, keeps the two gates at their own depths and preserves the finished south wing',async()=>{
  const bytes=read(s.tile+'.glb'),parent=new Group(),south=createPierWingTile(createPierNineteenSouth,{planCut:pier19Cut,deferCut:true,mountRelief:pier19Relief}),
    gate=createPierWingTile(createPierNineteenGate,{planCut:archCut,deferCut:true,mountRelief:archRelief});let mounted;
  const stream=new TileStreamer({parent,materials:createSharedMaterials(),night:createNightMaterials(),manifest:{world:'sf',tiles:[packed?manifest:{...manifest,glb:null}]},
    base:'/',ground:()=>s.grade,roads:null,colliders:new Map([[s.tile,collider]]),radius:100,glbRetryMs:0,
    loadGltf:()=>createTileLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength),''),
    prepareBuildingGeometry(id,geo,matrix,group){
      if(!geo.userData.fcBuildings?.some(([n])=>n===s.building))return;
      assert.ok(archCut(id,geo,matrix));assert.equal(archCut('other',geo,matrix),null);
      const old=geo.getIndex().array.slice();south.prepare(id,geo,matrix,group);gate.prepare(id,geo,matrix,group);assert.deepEqual(old,geo.getIndex().array);
    },onReady(group){south.mount(group);gate.mount(group);gate.mount(group);mounted=group;}});
  try{
    for(let i=0;i<6000;i++){stream.update(...s.north,42);if(stream.settled())break;await new Promise(r=>setTimeout(r,5));}
    assert.ok(mounted);parent.updateWorldMatrix(true,true);const g=parent.getObjectByName('Pier 19 monumental street gateway');assert.ok(g);
    const ray=(u,y,d,dir=inside)=>new Raycaster(new Vector3(...P(u,y,d)),dir,.0001,120).intersectObject(parent,true)[0];
    for(const u of [-11.74,-9.14,-6.28]){const h=ray(u,5.25,-3.3);assert.match(h.object.name,/closed metal screen/);close(local19(h.point.x,h.point.z)[1],gateDepth(u));}
    for(const u of [-9.73,-8.51,-7.03]){const shutter=ray(u,10.57,-3.3);assert.match(shutter.object.name,/slatted shutter/);close(local19(shutter.point.x,shutter.point.z)[1],1.15,.035);}
    for(const u of [-10.63,-8.69,-6.63]){const h=ray(u,8.04,-3.4);assert.ok(h.distance>20,'open view down shed, '+u+' '+h.object.name+' '+h.distance);}
    for(const [u,y,re] of [[3.27,5.23,/green door/],[8.82,6.17,/industrial glazing/],[12.09,7.13,/industrial glazing/]])assert.match(ray(u,y,-2.1).object.name,re);
    for(const u of [-17.6,-12.4,-9.14,-8.52,-6.33,-.81,.76])close(ray(u,23,.1,down).point.y,archCrest(u),.056,'crest');
    for(const [u,d,y] of [[-17,4.05,archRoof(4.05)],[-11.52,4,aisleY(-11.52,4)],[-.85,5.62,archRoof(5.62)],[8.8,3.27,11.495],[-8.6,24,s.roof],[-26.8,5.1,s.roof]]){
      close(ray(u,23,d,down).point.y,y,.057,'roof '+u+'/'+d);
    }
    gate.setNight(.88);assert.ok(g.getObjectByName('Pier 19 gateway shed work lights').material.emissiveIntensity>4);
    assert.ok(g.getObjectByName('Pier 19 gateway cast PIER 19 inscription').geometry.attributes.position.count>100);
    let disposed=0;for(const o of g.children)o.geometry.addEventListener('dispose',()=>disposed++);const n=g.children.length;
    gate.unload(mounted);south.unload(mounted);assert.equal(disposed,n);
  }finally{stream.dispose();}
});
test('normal walking enters through the vault and reaches the closed leaf or the actual flanking stone, then reverses to the sidewalk',()=>{
 const base=world(),prior=pier19FootWorld(base),w=pier19ArchFootWorld(prior);assert.notEqual(prior,w);assert.equal(pier19ArchFootWorld(w),w);
 for(const [u,stop] of [[-17.05,facadeDepth(-17.05)-.10-.18-.35],[-10.86,gateDepth(-10.86)-.06-.35],[-8.35,gateDepth(-8.35)-.06-.35],[-6.72,gateDepth(-6.72)-.06-.35],[-.83,facadeDepth(-.83)-.10-.18-.35],[3.24,pier19.face+pier19.leaf-.04-.35]]){
   const [x,,z]=P(u,0,-3.7),heading=Math.atan2(inside.x,-inside.z);let f=makeFoot(x,meshGroundHeight(w,x,z),z,heading);
   for(let i=0;i<250;i++)f=stepFoot(w,f,{throttle:1,steer:0,brake:0,actions:0},[],[]);
   close(local19(f.x,f.z)[1],stop,.065,'real contact '+u);
   f.heading+=Math.PI;
   for(let i=0;i<175;i++)f=stepFoot(w,f,{throttle:1,steer:0,brake:0,actions:0},[],[]);
   assert.ok(local19(f.x,f.z)[1]<-3.25,'clear exit '+u);
 }
});
test('falling and standing on the two towers, stepped crest and measured roof agree with the visible surface',()=>{
 const base=world(),w=pier19ArchFootWorld(pier19FootWorld(base)),g=createPierNineteenGate();g.updateWorldMatrix(true,true);
 try{
   for(const [u,d] of [[-18.2,-.24],[-17.01,1.75],[-14.75,-.64],[-12.17,-.52],[-10.12,-.38],[-9.14,-.56],[-8.19,.19],[-4.21,-.38],[-1.6,1.6],[.94,.18],[-18.1,4.33],[-12.6,4.4],[-7.84,8.25],[-.97,4.55]]){
     const [x,,z]=P(u,0,d),h=new Raycaster(new Vector3(x,23,z),down,.001,18).intersectObject(g,true)[0];assert.ok(h);
     close(surfaceHeight(w,x,z,h.point.y+.18),h.point.y,.075,'support '+u+'/'+d);
     let f=makeFoot(x,23,z,0);
     for(let i=0;i<220;i++)f=stepFoot(w,f,{throttle:0,steer:0,brake:0,actions:0},[],[]);
     assert.ok(f.grounded);close(f.y,h.point.y,.075,'landing '+u+'/'+d);
   }
   const ground=(x,z)=>meshGroundHeight(base,x,z),art=createPierNineteenGate(ground);art.updateWorldMatrix(true,true);
   try{for(const [u,d] of [[-17,-2.4],[-11.8,-.81],[-7.88,.33],[-1.15,-2.61]]){
     const [x,,z]=P(u,0,d),hit=new Raycaster(new Vector3(x,6.2,z),down,.001,4).intersectObject(art.getObjectByName('Pier 19 gateway concrete approach'),true)[0];
     assert.ok(hit);close(hit.point.y,pier19ArchFloor(x,z,ground),.028,'ground '+u+'/'+d);
   }}finally{art.userData.dispose();}
 }finally{g.userData.dispose();}
});
test('the host keeps the complete north-wing collision plane across 11 held walking approaches',()=>{
  const old=pier19FootWorld(world()),next=pier19ArchFootWorld(old),a=[-572.09,-778.02],b=[-563.93,-766.97],l=Math.hypot(b[0]-a[0],b[1]-a[1]),axis=b.map((v,i)=>(v-a[i])/l),out=[-axis[1],axis[0]];
  const head=Math.atan2(-out[0],out[1]);
  for(const u of [.55,1.35,2.49,3.60,4.72,5.86,7.02,8.10,9.58,11.29,13.20]){
    const p=[a[0]+axis[0]*u+out[0]*2.35,a[1]+axis[1]*u+out[1]*2.35],ends=[];
    for(const w of [old,next]){
      let f=makeFoot(p[0],meshGroundHeight(w,...p),p[1],head);
      for(let i=0;i<240;i++)f=stepFoot(w,f,{throttle:1,steer:0,brake:0,actions:0},[],[]);
      ends.push([f.x,f.z]);
    }
    close(Math.hypot(ends[0][0]-ends[1][0],ends[0][1]-ends[1][1]),0,.019,'baseline north contact at '+u);
    close((ends[1][0]-a[0])*out[0]+(ends[1][1]-a[1])*out[1],.35,.019,'wall normal');
  }
});

test('close ground view meets the rolled shutter behind its guides and an enclosed distant receiving shed',()=>{
 const g=createPierNineteenGate(),camera=new PerspectiveCamera(62,1120/660,.01,200);
 camera.position.set(-563.292,5.229,-752.987);camera.lookAt(-557.987,5.479,-756.743);
 g.updateWorldMatrix(true,true);camera.updateMatrixWorld(true);
 try{
   const points=[[797,77,/slatted shutter/],[799,84,/slatted shutter/],[803,90,/slatted shutter/],
     [550,264,/shed trusses/],[575,268,/shed trusses/],[598,267,/shed trusses/]];
   for(const [x,y,object] of points){
     const ray=new Raycaster();ray.setFromCamera(new Vector2(2*(x+.5)/1120-1,1-2*(y+.5)/660),camera);
     const hit=ray.intersectObject(g,true)[0];assert.ok(hit,'camera ray '+x+'/'+y);assert.match(hit.object.name,object);
   }
 }finally{g.userData.dispose();}
});
