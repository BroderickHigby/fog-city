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
import {pier17,pier17Cut,pier17Relief,pier17FootWorld,pier17Point} from './pier-seventeen-site.mjs';
import {createPierSeventeen} from './pier-seventeen.js';
import {gable as s,gablePoint as P,gableLocal,gableCut,gableRelief,gableFloor,gableFootWorld,roofY,monitorY} from './pier-seventeen-gable-site.mjs';
import {createPierSeventeenGable} from './pier-seventeen-gable.js';
const read=n=>readFileSync(new URL('../../public/tiles/sf/'+n,import.meta.url));
const manifest=JSON.parse(read('manifest.json')).tiles.find(t=>t.id===s.tile),collider=JSON.parse(read(s.tile+'.collider.json'));
const down=new Vector3(0,-1,0),inside=new Vector3(s.axis[1],0,-s.axis[0]);
const close=(got,want,t=.025,tag='')=>assert.ok(Math.abs(got-want)<t,tag+' '+got+' vs '+want);
const world=()=>prepareWorld(read('world.colliders.bin'),JSON.parse(read('roads.json')),JSON.parse(read('boundary.json'))).world;
for(const packed of [true,false])test((packed?'packed':'fallback')+' mounts the open freight gable beside the accepted workshop and preserves its glass, canopy and distant roof',async()=>{
  const bytes=read(s.tile+'.glb'),parent=new Group(),g=createPierWingTile(createPierSeventeenGable,{planCut:gableCut,deferCut:true,mountRelief:gableRelief});
  const workshop=createPierWingTile(createPierSeventeen,{planCut:pier17Cut,deferCut:true,mountRelief:pier17Relief});let mounted;
  const stream=new TileStreamer({parent,materials:createSharedMaterials(),night:createNightMaterials(),manifest:{world:'sf',tiles:[packed?manifest:{...manifest,glb:null}]},
    base:'/',ground:()=>s.grade,roads:null,colliders:new Map([[s.tile,collider]]),radius:100,glbRetryMs:0,
    loadGltf:()=>createTileLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength),''),
    prepareBuildingGeometry(id,geo,matrix,group){
      if(!geo.userData.fcBuildings?.some(([n])=>n===s.building))return;
      assert.ok(gableCut(id,geo,matrix));assert.equal(gableCut('other',geo,matrix),null);
      const old=geo.getIndex().array.slice();workshop.prepare(id,geo,matrix,group);g.prepare(id,geo,matrix,group);assert.deepEqual(old,geo.getIndex().array);
    },onReady(group){workshop.mount(group);g.mount(group);g.mount(group);mounted=group;}});
  try{
    for(let i=0;i<6000;i++){stream.update(...s.south,40);if(stream.settled())break;await new Promise(r=>setTimeout(r,5));}
    assert.ok(mounted);parent.updateWorldMatrix(true,true);const shed=parent.getObjectByName('Pier 17 west receiving shed');assert.ok(shed);
    const ray=(v,y,d,dir,start=P(v,y,d))=>new Raycaster(new Vector3(...start),dir,.001,90).intersectObject(parent,true);
    for(const v of [14.14,16.35,17.62]){const hit=ray(v,5.27,-2,inside)[0];assert.match(hit.object.name,/receiving bay/);close(gableLocal(hit.point.x,hit.point.z)[1],s.receive-.013,.018,'visible partition');}
    for(const v of [9.92,11.9,20.86,23.02]){
      const hit=ray(v,5.12,-1,inside)[0];assert.match(hit.object.name,/braced timber/);assert.ok(hit.distance>.91&&hit.distance<1.10);
    }
    for(const v of [25.43,27.13,28.81])assert.match(ray(v,7.82,-1,inside)[0].object.name,/industrial glazing/);
    assert.match(ray(28.28,5.29,-1,inside)[0].object.name,/industrial glazing/);
    assert.match(ray(2.32,4.92,-1,inside)[0].object.name,/painted steelwork/);
    for(const [v,d,y] of [[2.40,2,roofY(2.4,2)],[9.18,3.18,roofY(9.18,3.18)],[16.14,2.4,roofY(16.14,2.4)],[16.14,6.47,monitorY(16.14,6.47)],[14.15,10,monitorY(14.15,10)],[26.13,4.65,roofY(26.13,4.65)],[24.8,15,roofY(24.8,15)],[12.2,24,s.roof],[16.2,47,s.roof]]){
      const hit=ray(v,23,d,down)[0];assert.ok(hit,'roof at '+v+'/'+d);close(hit.point.y,y,.049,'roof '+v+'/'+d);
    }
    for(const v of [4.1,7.12,10.3,16.45]){
      const h=ray(0,0,0,new Vector3(pier17.axis[1],0,-pier17.axis[0]),pier17Point(v,5.41,-1))[0];
      if(v<12)assert.match(h.object.name,/workshop glass/);else assert.ok(h.distance>8);
    }
    const preserved=ray(0,0,0,down,pier17Point(16.66,20,5))[0];assert.match(preserved.object.name,/standing-seam roof/);
    g.setNight(.84);assert.ok(shed.getObjectByName('Pier 17 gable work lamps').material.emissiveIntensity>2.3);
    const before=shed.children.length;let disposed=0;for(const m of shed.children)m.geometry.addEventListener('dispose',()=>disposed++);
    g.unload(mounted);workshop.unload(mounted);assert.equal(disposed,before);
  }finally{stream.dispose();}
});
test('walking routes enter the first receiving bay, stop at the actual partition, and meet the timber or side-door faces',()=>{
  const base=world(),prior=pier17FootWorld(base),w=gableFootWorld(prior);assert.notEqual(w,prior);assert.equal(gableFootWorld(w),w);
  const heading=Math.atan2(inside.x,-inside.z);
  for(const [v,stop] of [[2.29,s.staffDepth-.035-.35],[9.62,-.35],[11.37,-.35],[13.33,.27-.35],[15.19,s.receive-.35],[17.04,s.receive-.35],[21.50,-.35],[25.99,-.35],[28.16,s.staffDepth-.035-.35]]){
    const [x,,z]=P(v,0,-2.2);let f=makeFoot(x,meshGroundHeight(w,x,z),z,heading);
    for(let i=0;i<415;i++)f=stepFoot(w,f,{throttle:1,steer:0,brake:0,actions:0},[],[]);
    close(gableLocal(f.x,f.z)[1],stop,.038,'held entry '+v);
  }
});
test('standing on the actual sloped roof or raised monitor matches the rendered height, with the floor continuous from the apron to the receiving aisle',()=>{
  const base=world(),w=gableFootWorld(pier17FootWorld(base)),ground=(x,z)=>meshGroundHeight(base,x,z),art=createPierSeventeenGable(null,ground);
  art.updateWorldMatrix(true,true);
  try{
    for(const v of [.56,2.49,7.97,12.15,13.23,15.45,16.62,18.87,21.15,25.82,28.34,29.38])for(const d of [.08,2.45,5.38,6.34,10.61,15.55,17.41,20.15]){
      const [x,,z]=P(v,0,d),hit=new Raycaster(new Vector3(x,24,z),down,.01,18).intersectObject(art,true)[0];
      assert.ok(hit);const y=hit.point.y;close(surfaceHeight(w,x,z,y+.15),y,.073,'standing '+v+'/'+d);
    }
    // These points lie on the gable side of the higher retained workshop
    // backing. Their USGS medians distinguish the true pitch from a broad
    // upslope blended into the shared roof.
    for(const [u,d,median] of [[28.8,12,10.62],[29.3,12,10.62],[28.9,15.8,10.56]]){
      const x=s.north[0]+u*s.axis[0]+d*s.axis[1],z=s.north[1]+u*s.axis[1]-d*s.axis[0];
      const hit=new Raycaster(new Vector3(x,24,z),down,.001,18).intersectObject(art,true)[0];
      assert.ok(hit);close(hit.point.y,median,.17,'laser at rear roof joint');
      let f=makeFoot(x,24,z,0);
      for(let i=0;i<220;i++)f=stepFoot(w,f,{throttle:0,steer:0,brake:0,actions:0},[],[]);
      assert.ok(f.grounded);close(f.y,hit.point.y,.075,'fall at rear roof joint');
    }
    for(const [v,d] of [[2.48,-.28],[8.52,-1.18],[15.51,-2.94],[16.4,.42],[17.44,6.12],[15.73,11.55]]){
      const [x,,z]=P(v,0,d),hit=new Raycaster(new Vector3(x,6.0,z),down,.01,4).intersectObject(art.getObjectByName('Pier 17 gable apron and receiving floor'))[0];
      assert.ok(hit);close(hit.point.y,gableFloor(x,z,ground),.036,'floor');
    }
  }finally{art.userData.dispose();}
});

test('both eaves descend continuously from the one ridge and the bonded pale shoulder meets the lower charcoal valley',()=>{
  const parent=new Group(),w=gableFootWorld(pier17FootWorld(world()));
  const a=createPierSeventeenGable(),b=createPierSeventeen();parent.add(a,b);parent.updateWorldMatrix(true,true);
  function surface(point){
    const eye=new Vector3(point[0],20,point[2]),hit=new Raycaster(eye,down,.01,15).intersectObject(parent,true)[0];
    assert.ok(hit,'covered by the mesh');
    close(surfaceHeight(w,eye.x,eye.z,hit.point.y+.15),hit.point.y,.075,'supported eave');
    return hit.point.y;
  }
  try{
    for(const d of [.85,2.2,5.3]){
      const north=[0.04,.55,1.08,1.62,2.21,3.02,4.12,5.89].map(v=>surface(P(v,0,d)));
      assert.ok(north.every((h,i)=>!i||h>north[i-1]+.10),'north roof has a continuous uphill pitch');
      const profile=[[25,12.08],[26,11.72],[27,11.34],[28,10.98],[29,10.60],[s.length-.018,10.40]].map(([v,height])=>{
        const y=surface(P(v,0,d));close(y,height,.12,'surveyed south pitch');return y;
      });
      for(const [u,h] of [[.02,10.39],[.43,10.28],[.87,10.17],[1.27,10.08],[1.52,10.01]]){
        const y=surface(pier17Point(u,0,d));close(y,h,.065,'surveyed shoulder');profile.push(y);
      }
      assert.ok(profile.every((y,i)=>!i||y<=profile[i-1]+.012),'one decreasing plane across municipal vertex');
    }
    // The two sections share both endpoints of the drip. The actual dark
    // workshop cap is the final checked part of its distinct rising pitch.
    for(const u of [.15,.64,1.19,1.47])surface(pier17Point(u,0,.06));
    close(surface(pier17Point(1.68,0,.06)),10.15,.035,'accepted workshop cap');
  }finally{a.userData.dispose();b.userData.dispose();}
});


test('a falling walker lands on the bonded outer drip without touching the former shed wall',()=>{
  const w=gableFootWorld(pier17FootWorld(world())),art=new Group();
  const gableArt=createPierSeventeenGable(),workshopArt=createPierSeventeen();
  art.add(gableArt,workshopArt);art.updateWorldMatrix(true,true);
  const stations=[
    [s,29.51,-.045],[s,29.51,.04],[s,29.51,.12],
    [pier17,.10,-.045],[pier17,.10,.04],[pier17,.10,.12],[pier17,.10,.6],
    [pier17,.60,-.045],[pier17,1.20,.04]
  ];
  try{
    for(const [site,u,d] of stations){
      // Match the public camera survey's perpendicular street transects.
      const x=site.north[0]+u*site.axis[0]+d*site.axis[1],z=site.north[1]+u*site.axis[1]-d*site.axis[0];
      const hit=new Raycaster(new Vector3(x,24,z),down,.01,17).intersectObject(art,true)[0];assert.ok(hit);
      let f=makeFoot(x,24,z,0);
      for(let i=0;i<220;i++)f=stepFoot(w,f,{throttle:0,steer:0,brake:0,actions:0},[],[]);
      assert.ok(f.grounded);close(f.y,hit.point.y,.075,'drip support '+u+'/'+d);
      assert.ok(Math.hypot(f.x-x,f.z-z)<.003,'stationary drop '+u+'/'+d);
    }
  }finally{gableArt.userData.dispose();workshopArt.userData.dispose();}
});
