import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {Group,Raycaster,Vector3} from 'three';
import {createTileLoader} from '../../src/render/gltf-loader.ts';
import {createSharedMaterials} from '../../src/render/materials.ts';
import {createNightMaterials} from '../../src/render/props.ts';
import {TileStreamer} from '../../src/render/tile-streamer.ts';
import {makeFoot,stepFoot} from '../../src/sim/foot.ts';
import {meshGroundHeight,surfaceHeight} from '../../src/sim/world.ts';
import {prepareWorld} from '../world.mjs';
import {createPierWingTile} from './pier-wing-tile.mjs';
import {pier19 as s,P19 as P,local19,pier19Cut,pier19Relief,pier19Floor,pier19FootWorld,sidePlan,roof19,pier19Racks} from './pier-nineteen-south-site.mjs';
import {createPierNineteenSouth} from './pier-nineteen-south.js';
const read=n=>readFileSync(new URL('../../public/tiles/sf/'+n,import.meta.url));
const manifest=JSON.parse(read('manifest.json')).tiles.find(t=>t.id===s.tile),collider=JSON.parse(read(s.tile+'.collider.json'));
const inside=new Vector3(s.axis[1],0,-s.axis[0]),down=new Vector3(0,-1,0),sideIn=new Vector3(-s.axis[0],0,-s.axis[1]);
const close=(got,want,t=.03,tag='')=>assert.ok(Math.abs(got-want)<=t,tag+' '+got+' vs '+want);
const world=()=>prepareWorld(read('world.colliders.bin'),JSON.parse(read('roads.json')),JSON.parse(read('boundary.json'))).world;
for(const packed of [true,false])test((packed?'packed':'fallback')+' replaces only the short office body, streams its three west apertures and keeps distant roof/monument in place',async()=>{
  const bytes=read(s.tile+'.glb'),parent=new Group(),layer=createPierWingTile(createPierNineteenSouth,{planCut:pier19Cut,deferCut:true,mountRelief:pier19Relief});
  let mounted;
  const stream=new TileStreamer({parent,materials:createSharedMaterials(),night:createNightMaterials(),manifest:{world:'sf',tiles:[packed?manifest:{...manifest,glb:null}]},
    base:'/',ground:()=>s.grade,roads:null,colliders:new Map([[s.tile,collider]]),radius:100,glbRetryMs:0,
    loadGltf:()=>createTileLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength),''),
    prepareBuildingGeometry(id,geo,matrix,group){
      if(!geo.userData.fcBuildings?.some(([n])=>n===s.building))return;
      assert.ok(pier19Cut(id,geo,matrix));assert.equal(pier19Cut('other',geo,matrix),null);
      const old=geo.getIndex().array.slice();layer.prepare(id,geo,matrix,group);assert.deepEqual(old,geo.getIndex().array);
    },onReady(group){layer.mount(group);layer.mount(group);mounted=group;}});
  try{
    for(let i=0;i<6000;i++){stream.update(...s.south,42);if(stream.settled())break;await new Promise(r=>setTimeout(r,5));}
    assert.ok(mounted);parent.updateWorldMatrix(true,true);const own=parent.getObjectByName('Pier 19 south bulkhead office');assert.ok(own);
    const ray=(u,y,d,dir=inside)=>new Raycaster(new Vector3(...P(u,y,d)),dir,.001,60).intersectObject(parent,true)[0];
    for(const u of [3.14,4.02]){const h=ray(u,5.08,-1.9);assert.match(h.object.name,/green door/);close(local19(h.point.x,h.point.z)[1],s.face+s.leaf-.035);}
    for(const [u,y] of [[3.36,7.12],[8.88,6.20],[12.11,6.98]]){const h=ray(u,y,-1.9);assert.match(h.object.name,/industrial glazing/);assert.ok(h.distance>1.5);}
    for(const u of [3.22,6,9.5,12.49,14.76]){
      close(ray(u,23,2.4,down).point.y,roof19(2.4));close(ray(u,23,6.31,down).point.y,roof19(6.31));
      close(ray(u,23,s.face,down).point.y,s.cap,.025);
    }
    for(const [u,d] of [[-4,4],[8,14],[7,55]]){const h=ray(u,23,d,down);assert.ok(h);assert.ok(!h.object.name.startsWith('Pier 19'));close(h.point.y,s.roof,.045);}
    for(const [t,y,pattern] of [[2.8,4.93,/green door/],[3.37,7.23,/industrial glazing/],[6.7,6.94,/industrial glazing/]]){
      const [u,d]=sidePlan(t,-1);const h=ray(u,y,d,sideIn);assert.match(h.object.name,pattern);
    }
    layer.setNight(.87);assert.ok(own.getObjectByName('Pier 19 service room light').material.emissiveIntensity>1.7);
    let disposed=0;const n=own.children.length;for(const m of own.children)m.geometry.addEventListener('dispose',()=>disposed++);
    layer.unload(mounted);assert.equal(disposed,n);
  }finally{stream.dispose();}
});
test('held walking contacts meet the recessed paired leaves, the raised sills, and the sheltered south return door',()=>{
  const base=world(),w=pier19FootWorld(base);assert.notEqual(w,base);assert.equal(pier19FootWorld(w),w);
  const heading=Math.atan2(inside.x,-inside.z);
  for(const [u,stop] of [[3.24,s.face+s.leaf-.04-.35],[3.96,s.face+s.leaf-.04-.35],[6.22,s.face-.12-.35],[9.17,s.face-.12-.35],[12.22,s.face-.12-.35]]){
    const [x,,z]=P(u,0,-2.75);let f=makeFoot(x,meshGroundHeight(w,x,z),z,heading);
    for(let i=0;i<200;i++)f=stepFoot(w,f,{throttle:1,steer:0,brake:0,actions:0},[],[]);
    close(local19(f.x,f.z)[1],stop,.043,'front contact '+u);
  }
  const [u,d]=sidePlan(3.26,-2.0),[x,,z]=P(u,0,d);let f=makeFoot(x,meshGroundHeight(w,x,z),z,Math.atan2(sideIn.x,-sideIn.z));
  for(let i=0;i<200;i++)f=stepFoot(w,f,{throttle:1,steer:0,brake:0,actions:0},[],[]);
  const [v,e]=local19(f.x,f.z);close(v,sidePlan(e-s.face,s.leaf-.04-.35)[0],.045,'return leaf');
});
test('top of each drawn cap step and the inward-pitched membrane support a stationary falling walker',()=>{
  const base=world(),w=pier19FootWorld(base),ground=(x,z)=>meshGroundHeight(base,x,z),art=createPierNineteenSouth(ground);art.updateWorldMatrix(true,true);
  const rays=[[3.12,-1.17],[4.55,-.95],[11.25,-.62],[7.22,-.38],[8.67,.61],[7.62,4.24],[9.19,8.12],
    ...[[2,-.54],[3.36,-.35],[7.33,0],[7.55,.89]].map(([t,q])=>sidePlan(t,q))];
  try{
    for(const [u,d] of rays){const [x,,z]=P(u,0,d),h=new Raycaster(new Vector3(x,23,z),down,.01,19).intersectObject(art,true)[0];assert.ok(h);
      close(surfaceHeight(w,x,z,h.point.y+.17),h.point.y,.07,'support '+u+'/'+d);let f=makeFoot(x,22,z,0);
      for(let i=0;i<200;i++)f=stepFoot(w,f,{throttle:0,steer:0,brake:0,actions:0},[],[]);
      assert.ok(f.grounded);close(f.y,h.point.y,.075,'standing '+u+'/'+d);assert.ok(Math.hypot(f.x-x,f.z-z)<.02,'station '+u+'/'+d+' movement '+Math.hypot(f.x-x,f.z-z));
    }
    for(const [i,rack] of pier19Racks.entries()){
      assert.equal(rack.kind,'bike-rack-u');close(rack.y,pier19Floor(rack.x,rack.z,ground),.012,'rack foot '+i);
      const [u,d]=local19(rack.x,rack.z);close(u,[6.5,10.8,14.6][i]);close(d,s.face-1.1);
    }
    for(const [u,d] of [[2.1,-2.7],[5.34,-1.14],[8.4,-3.16],[3.4,-.37]]){
      const [x,,z]=P(u,0,d),hit=new Raycaster(new Vector3(x,5.87,z),down,.01,4).intersectObject(art.getObjectByName('Pier 19 scored sidewalk'),true)[0];
      assert.ok(hit);close(hit.point.y,pier19Floor(x,z,ground),.045,'graded sidewalk');
    }
  }finally{art.userData.dispose();}
});
test('the surveyed service apron carries perpendicular and along-return approaches, including a full ascent from untouched low ground',()=>{
  const base=world(),w=pier19FootWorld(base),ground=(x,z)=>meshGroundHeight(base,x,z),art=createPierNineteenSouth(ground);
  art.updateWorldMatrix(true,true);const paving=art.getObjectByName('Pier 19 scored sidewalk');
  const returnEnd=[-535.54,-745.16],span=Math.hypot(returnEnd[0]-s.south[0],returnEnd[1]-s.south[1]);
  const axis=returnEnd.map((v,i)=>(v-s.south[i])/span),normal=[-axis[1],axis[0]];
  const point=(u,q)=>[s.south[0]+u*axis[0]+q*normal[0],s.south[1]+u*axis[1]+q*normal[1]];
  function floor(x,z){return pier19Floor(x,z,ground)??ground(x,z);}
  try{
    for(const [u,d,y] of [[17.857,7.994,3.73],[18,6,3.70],[18,8,3.73],[18,10,3.76],[20,6,3.73],[20,8,3.75],[20,10,3.77]]){
      const [x,,z]=P(u,0,d),h=new Raycaster(new Vector3(x,9,z),down,.01,12).intersectObject(paving,true)[0];
      assert.ok(h);close(h.point.y,y,.043,'laser '+u+'/'+d);close(floor(x,z),h.point.y,.032,'physical paving');
    }
    for(const [station,out] of [[2.25,5.80],[6.20,5.80],[7.30,5.80],[7.30,14]]){
      const [x,z]=point(station,out),heading=Math.atan2(-normal[0],normal[1]);let f=makeFoot(x,floor(x,z),z,heading);
      if(out===14){assert.equal(pier19Floor(x,z,ground),null);assert.ok(f.y<2.30);}
      for(let i=0;i<600;i++)f=stepFoot(w,f,{throttle:1,steer:0,brake:0,actions:0},[],[]);
      assert.ok(f.grounded);const stop=(f.x-s.south[0])*normal[0]+(f.z-s.south[1])*normal[1];
      assert.ok(stop<2.15 && stop>.83,'side reached, '+station+'/'+out+' ending '+stop);assert.ok(f.y>3.54);
    }
    const [x,z]=point(.21,2.22);let f=makeFoot(x,floor(x,z),z,Math.atan2(axis[0],-axis[1]));
    for(let i=0;i<240;i++){
      f=stepFoot(w,f,{throttle:1,steer:0,brake:0,actions:0},[],[]);
      if((f.x-s.south[0])*axis[0]+(f.z-s.south[1])*axis[1]>=7.38)break;
    }
    assert.ok((f.x-s.south[0])*axis[0]+(f.z-s.south[1])*axis[1]>=7.38);
  }finally{art.userData.dispose();}
});
