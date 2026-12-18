import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {BufferGeometry,Color,Float32BufferAttribute,Group,Raycaster,Vector3} from 'three';
import {createTileLoader} from '../../src/render/gltf-loader.ts';
import {createSharedMaterials} from '../../src/render/materials.ts';
import {createNightMaterials} from '../../src/render/props.ts';
import {TileStreamer} from '../../src/render/tile-streamer.ts';
import {meshGroundHeight,surfaceHeight} from '../../src/sim/world.ts';
import {makeFoot,stepFoot} from '../../src/sim/foot.ts';
import {prepareWorld} from '../world.mjs';
import {createPierWingTile} from './pier-wing-tile.mjs';
import {pier17 as s,pier17Cut,pier17Relief,pier17Point as P,pier17Local,pier17Floor,metalRoof,canopyRoof,pier17FootWorld,pier17BenchSites,paintPier17Seats,trimPier17Relief} from './pier-seventeen-site.mjs';
import {createPierSeventeen} from './pier-seventeen.js';

const read=n=>readFileSync(new URL('../../public/tiles/sf/'+n,import.meta.url));
const manifest=JSON.parse(read('manifest.json')).tiles.find(t=>t.id===s.tile),survey=JSON.parse(read(s.tile+'.collider.json'));
const inward=new Vector3(s.axis[1],0,-s.axis[0]),down=new Vector3(0,-1,0);
const near=(a,b,tol=.02,what='')=>assert.ok(Math.abs(a-b)<tol,what+' '+a+' vs '+b);
for(const packed of [true,false])test((packed?'packed':'fallback')+' streams a pierced workshop wall and open canopy, retaining the shared shed',async()=>{
  const bytes=read(s.tile+'.glb'),layer=createPierWingTile(createPierSeventeen,{planCut:pier17Cut,deferCut:true,mountRelief:pier17Relief});
  let mounts=0;
  const stream=new TileStreamer({parent:new Group(),materials:createSharedMaterials(),night:createNightMaterials(),
    manifest:{world:'sf',tiles:[packed?manifest:{...manifest,glb:null}]},base:'/',ground:()=>s.grade,roads:null,
    colliders:new Map([[s.tile,survey]]),radius:100,glbRetryMs:0,
    loadGltf:()=>createTileLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength),''),
    prepareBuildingGeometry(id,geo,matrix,group){
      if(!geo.userData.fcBuildings?.some(([key])=>key===s.building))return;
      assert.ok(pier17Cut(id,geo,matrix),'registered source geometry');assert.equal(pier17Cut('other',geo,matrix),null);
      const old=geo.getIndex().array.slice();layer.prepare(id,geo,matrix,group);assert.deepEqual(geo.getIndex().array,old);
    },onReady(group){
      layer.mount(group);layer.mount(group);group.updateWorldMatrix(true,true);
      const wing=group.getObjectByName('Pier 17 street workshop');assert.ok(wing);
      const ray=(target,v,y,d,direction,far=25)=>new Raycaster(new Vector3(...P(v,y,d)),direction,.0001,far).intersectObject(target,true);
      // Intersections include the native tile, so a surviving stock outer face
      // or high roof is seen ahead of the appropriate frame, glass or membrane.
      for(const [l,r,low,high,n,depth] of [[...s.lower,s.lowerSill,s.lowerHead,3,.22],[...s.upper,s.upperSill,s.upperHead,14,.115]]){
        for(let i=0;i<n;i++){
          const v=l+(r-l)*(i+.48)/n,y=low+.42*(high-low);
          const hits=ray(group,v,y,-1,inward);assert.match(hits[0].object.name,/workshop glass/);near(hits[0].distance,1+depth);
          assert.ok(hits.some(h=>h.object.name.includes('workroom interior')));
        }
      }
      for(const v of [9.84,11.26]){const hit=ray(group,v,5.17,-1,inward)[0];assert.match(hit.object.name,/workshop glass/);near(hit.distance,1+s.leaf-.005);}
      for(const v of [2.14,8.73,13.71]){const hit=ray(group,v,5.14,-1,inward)[0];assert.match(hit.object.name,/charcoal/);near(hit.distance,1);}
      for(const [v,d] of [[2.67,1.9],[6.63,5],[12.21,7.22],[10.35,10.19],[15.9,2.4],[18.45,7],[18.85,11.57]]){
        const hit=ray(group,v,17,d,down)[0];assert.match(hit.object.name,/standing-seam/);
        near(hit.point.y,v>15.5?canopyRoof(v):metalRoof(v,d),.043,'local roof');
      }
      for(const [v,d] of [[6,12.14],[6,20],[16,17],[.30,14]]){
        const hit=ray(group,v,17,d,down)[0];assert.ok(!hit.object.name.startsWith('Pier 17'));near(hit.point.y,s.roof,.04,'unchanged rear roof');
      }
      for(const [v,d] of [[16.55,2],[16.72,5],[16.68,9],[18.70,8.5]]){
        const hit=ray(group,v,6,d,down)[0];assert.match(hit.object.name,/forecourt concrete/);near(hit.point.y,s.grade,.05);
      }
      for(const v of [16.54,18.7])assert.equal(ray(group,v,5.41,-1,inward,8.95).length,0,'open street approach under canopy');
      const ring=survey.buildings.find(b=>b.id===s.building).footprint;
      for(const [edge,dist] of [[3,3.4],[5,15],[5,60],[14,4.2],[16,5.3],[18,4.7]]){
        const a=ring[edge],b=ring[edge+1],len=Math.hypot(b[0]-a[0],b[1]-a[1]),ux=(b[0]-a[0])/len,uz=(b[1]-a[1])/len;
        const p=new Vector3(a[0]+ux*dist-uz,6.91,a[1]+uz*dist+ux);
        const hits=new Raycaster(p,new Vector3(uz,0,-ux),.01,1.10).intersectObject(group,true);
        assert.ok(hits.length&&hits.every(h=>!h.object.name.startsWith('Pier 17')),'retained adjacent wall '+edge);
      }
      layer.setNight(.85);assert.ok(wing.getObjectByName('Pier 17 external hooded fixture').material.emissiveIntensity>2);
      let disposed=0;for(const m of wing.children)m.geometry.addEventListener('dispose',()=>disposed++);
      const count=wing.children.length;layer.unload(group);assert.equal(disposed,count);mounts++;
    }});
  try{for(let i=0;i<6000;i++){stream.update(...s.north,40);if(stream.settled())break;await new Promise(r=>setTimeout(r,5));}assert.equal(mounts,1);}
  finally{stream.dispose();}
});
const world=()=>prepareWorld(read('world.colliders.bin'),JSON.parse(read('roads.json')),JSON.parse(read('boundary.json'))).world;
test('the two leaves stop walkers in the actual recess and the pedestrian canopy permits a street-to-plaza turn',()=>{
  const native=world(),w=pier17FootWorld(native);assert.notEqual(native,w);assert.equal(pier17FootWorld(w),w);
  const move=(f,heading,steps)=>{f={...f,heading};for(let i=0;i<steps;i++)f=stepFoot(w,f,{throttle:1,steer:0,brake:0,actions:0},[],[]);return f;};
  const heading=Math.atan2(inward.x,-inward.z);
  const enter=(v,d)=>{const [x,,z]=P(v,0,d);return makeFoot(x,meshGroundHeight(w,x,z),z,heading);};
  for(const [v,stop] of [[2.33,-.35],[4.7,-.35],[8.68,-.35],[9.91,.184],[11.26,.184],[14.54,-.35]]){
    const end=move(enter(v,-2.85),heading,220);near(pier17Local(end.x,end.z)[1],stop,.025,'held walk at '+v);
  }
  let f=enter(16.7,-1);
  for(let k=0;k<500&&pier17Local(f.x,f.z)[1]<8.55;k++)f=move(f,heading,1);
  assert.ok(pier17Local(f.x,f.z)[1]>8.45,'arrived inside the canopy');f=move(f,Math.atan2(s.axis[0],-s.axis[1]),125);
  assert.ok(pier17Local(f.x,f.z)[0]>19.8,'emerged south of the outside gutter');
});
test('roof, coping and canopy support standing feet, and the two independent kit seats sit on the drawn apron',()=>{
  const native=world(),w=pier17FootWorld(native);const ground=(x,z)=>meshGroundHeight(native,x,z);
  const wing=createPierSeventeen(null,ground);wing.updateWorldMatrix(true,true);const pavement=wing.getObjectByName('Pier 17 forecourt concrete');
  try{
    for(const [v,d,y] of [[4.11,3.6,metalRoof(4.11,3.6)],[12.36,5.04,metalRoof(12.36,5.04)],[7.2,10.69,metalRoof(7.2,10.69)],[16.62,4.3,canopyRoof(16.62)],[18.81,8.33,canopyRoof(18.81)],[8.85,.015,metalRoof(8.85,0)+.136],[5.17,14,s.roof]]){
      const [x,,z]=P(v,0,d),standing=surfaceHeight(w,x,z,y+.2);near(standing,y,.16,'standing support');
      let f=makeFoot(x,y+1.2,z,0);for(let k=0;k<145;k++)f=stepFoot(w,f,{throttle:0,steer:0,brake:0,actions:0},[],[]);
      assert.ok(f.grounded);near(f.y,y,.17,'drop');
    }
    for(const [v,d] of [[1.33,-.9],[9.13,-2.03],[10.31,.36],[16.65,2.34],[18.35,8.73]]){
      const [x,,z]=P(v,0,d),hit=new Raycaster(new Vector3(x,6,z),down,.001,4).intersectObject(pavement)[0];
      near(hit.point.y,pier17Floor(x,z,ground),.034,'apron contact');
    }
    for(const rawU of [.45,1,2,6,12])for(const depth of [.12,3.0,8,8.42,9.31,10.32,11.78]){
      // The independent street transect is perpendicular to the street face.
      const x=s.north[0]+rawU*s.axis[0]+depth*s.axis[1],z=s.north[1]+rawU*s.axis[1]-depth*s.axis[0];
      const visible=new Raycaster(new Vector3(x,20,z),down,.001,15).intersectObject(wing,true)[0];
      if(!visible){assert.ok(pier17Local(x,z)[0]<0);near(surfaceHeight(w,x,z,s.roof),s.roof,.012,'retained north roof');continue;}
      const y=visible.point.y,feet=surfaceHeight(w,x,z,y+.1);near(feet,y,.075,'fine roof support '+rawU+'/'+depth);
    }
    for(const seat of pier17BenchSites){assert.equal(seat.kind,'bench-city');near(seat.y,pier17Floor(seat.x,seat.z,ground),.015);}
    const seats=[...pier17BenchSites,{id:'park-bench'}].map(site=>({...site,tint:new Color(1,1,1)}));paintPier17Seats(seats);
    for(const seat of seats.slice(0,2))assert.deepEqual(seat.tint.toArray(),[7.8,6.1,7.3]);
    assert.deepEqual(seats[2].tint.toArray(),[1,1,1]);
  }finally{wing.userData.dispose();}
});

test('the near-detail courses start at the first surviving roof bay and restore upon unload',()=>{
  const g=new BufferGeometry(),all=[],indices=[];
  const v=(offset,y,d)=>{all.push(...P(s.length+offset,y,d));return all.length/3-1;};
  for(const y of [10.88,11.13]){
    const a=v(.008,y,-.05),b=v(.165,y,-.05),c=v(.165,y,209.65),d=v(.008,y,209.65);
    indices.push(a,b,c,c,d,a);
    const a2=v(.008,y,-.05),b2=v(.165,y,-.05),c2=v(.165,y+.08,-.05),d2=v(.008,y+.08,-.05);
    indices.push(a2,b2,c2,c2,d2,a2);
    const e=v(.008,y+.08,-.05),f=v(.165,y+.08,-.05),j=v(.165,y+.08,209.65),k=v(.008,y+.08,209.65);
    indices.push(e,f,j,j,k,e);
  }
  g.setAttribute('position',new Float32BufferAttribute(all,3));g.setIndex(indices);g.userData.fcBuildings=[[s.building,0,indices.length]];
  const old=g.attributes.position.array.slice(),restore=trimPier17Relief(g);
  assert.equal(typeof restore,'function');
  for(let i=0;i<old.length;i+=3){
    const [v0,d0]=pier17Local(old[i],old[i+2]),[vn,dn]=pier17Local(g.attributes.position.getX(i/3),g.attributes.position.getZ(i/3));
    near(vn,v0,.0001);near(dn,d0<1?s.run:d0,.0001);assert.equal(g.attributes.position.getY(i/3),old[i+1]);
  }
  restore();assert.deepEqual(old,g.attributes.position.array);g.dispose();
});
