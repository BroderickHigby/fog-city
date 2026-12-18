import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {Group,Raycaster,Vector3} from 'three';
import {createTileLoader} from '../../src/render/gltf-loader.ts';
import {createSharedMaterials} from '../../src/render/materials.ts';
import {createNightMaterials} from '../../src/render/props.ts';
import {TileStreamer} from '../../src/render/tile-streamer.ts';
import {meshGroundHeight} from '../../src/sim/world.ts';
import {makeFoot,stepFoot} from '../../src/sim/foot.ts';
import {prepareWorld} from '../world.mjs';
import {createPierWingTile} from './pier-wing-tile.mjs';
import {pierFifteenWing as s,fifteenReturn,pierFifteenPoint as point,planPierFifteenCut,mountPierFifteenRelief,pierFifteenFootWorld,pierFifteenFloor} from './pier-fifteen-site.mjs';
import {createPierFifteenWing} from './pier-fifteen.js';

const read=name=>readFileSync(new URL('../../public/tiles/sf/'+name,import.meta.url));
const manifest=JSON.parse(read('manifest.json')).tiles.find(t=>t.id===s.tile);
const survey=JSON.parse(read(s.tile+'.collider.json'));
const inward=new Vector3(s.axis[1],0,-s.axis[0]);

for(const packed of [true,false])test((packed?'packed':'fallback')+' replaces exactly edge 18 and its short stone return, mounts once and releases on unload',async()=>{
  const layer=createPierWingTile(createPierFifteenWing,{planCut:planPierFifteenCut,deferCut:true,mountRelief:mountPierFifteenRelief});
  const bytes=read(s.tile+'.glb');
  let mounts=0,prepared=0;
  const streamer=new TileStreamer({parent:new Group(),materials:createSharedMaterials(),night:createNightMaterials(),
    manifest:{world:'sf',tiles:[packed?manifest:{...manifest,glb:null}]},base:'/',ground:()=>s.grade,roads:null,
    colliders:new Map([[s.tile,survey]]),radius:100,glbRetryMs:0,
    loadGltf:()=>createTileLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength),''),
    prepareBuildingGeometry(id,geo,matrix,group){
      const range=geo.userData.fcBuildings?.find(([key])=>key===s.building);
      if(!range)return;
      const index=geo.getIndex(),original=index.array.slice();
      assert.equal(planPierFifteenCut('t0_0',geo,matrix),null);assert.ok(planPierFifteenCut(id,geo,matrix));
      layer.prepare(id,geo,matrix,group);assert.deepEqual(index.array,original);prepared++;
      group.userData.check15=()=>{
        const edits=[];
        for(let k=0;k<index.count;k+=3)if(original[k+1]!==index.getX(k+1)||original[k+2]!==index.getX(k+2))edits.push(k);
        assert.deepEqual(edits,[fifteenReturn.edge,s.edge].flatMap(e=>[range[1]+6*e,range[1]+6*e+3]));
      };
    },
    onReady(group){
      layer.setNight(.65);layer.mount(group);layer.mount(group);group.userData.check15();
      const front=group.getObjectByName('Pier 15 museum display wing');
      assert.ok(front);assert.equal(group.children.filter(c=>c===front).length,1);front.updateWorldMatrix(true,true);
      const cast=(u,y)=>new Raycaster(new Vector3(...point(u,y,2)),inward,.001,5).intersectObjects(front.children,false);
      for(const [spans,low,high,depth] of [[s.lower,s.lowerSill,s.lowerHead,s.lowerDepth],[s.upper,s.upperSill,s.upperHead,s.upperDepth]]){
        for(const [a,b] of spans){
          const hits=cast(a+(b-a)*.47,low+.47*(high-low));
          assert.match(hits[0].object.name,/museum glazing/);
          assert.ok(Math.abs(hits[0].distance-2-depth)<.004);
          assert.ok(hits.some(hit=>!hit.object.material.transparent&&hit.distance>hits[0].distance+.10));
          if(spans===s.lower){
            assert.ok(hits.some(hit=>hit.object.name==='Pier 15 hanging exhibit graphics'));
            assert.match(cast((a+b)/2,s.lowerSill-.04)[0].object.name,/plaster/);
          }
        }
      }
      assert.match(cast(8.4,s.grade+2.2)[0].object.name,/plaster/);
      const [ux,uz]=fifteenReturn.axis,returnIn=new Vector3(uz,0,-ux);
      for(const station of [.13,.43,.75])for(const y of [s.grade+.3,s.grade+3.2,s.upperHead-.25]){
        const origin=new Vector3(fifteenReturn.north[0]+station*ux-uz*1.2,y,fifteenReturn.north[1]+station*uz+ux*1.2);
        const hit=new Raycaster(origin,returnIn,.01,1.8).intersectObjects(front.children,false)[0];
        assert.match(hit.object.name,/plaster/);assert.ok(Math.abs(hit.distance-1.2)<.025);
      }
      const stone=front.getObjectByName('Pier 15 mineral plaster and cornice').geometry.attributes.position;
      for(let i=0;i<stone.count;i++){
        if(stone.getZ(i)<-.33)assert.ok(stone.getY(i)<=s.roof+.025,'isolated cap past cornice end');
      }
      const art=front.getObjectByName('Pier 15 hanging exhibit graphics').material;
      assert.ok(art.emissiveIntensity>0);layer.setNight(0);assert.equal(art.emissiveIntensity,0);
      let released=0;for(const m of front.children)m.geometry.addEventListener('dispose',()=>released++);
      layer.unload(group);assert.equal(released,front.children.length);assert.equal(front.parent,null);mounts++;
    }});
  try{
    for(let i=0;i<6000;i++){streamer.update(...s.north,40);if(streamer.settled())break;await new Promise(r=>setTimeout(r,5));}
    assert.equal(prepared,1);assert.equal(mounts,1);
  }finally{streamer.dispose();}
});

test('walker contacts the visible solid sill at each display and the plinth between them',()=>{
  const {world}=prepareWorld(read('world.colliders.bin'),JSON.parse(read('roads.json')),JSON.parse(read('boundary.json')));
  const foot=pierFifteenFootWorld(world);assert.notEqual(world,foot);assert.equal(pierFifteenFootWorld(foot),foot);
  for(const [u,nose] of [...s.lower.map(([a,b])=>[(a+b)/2,s.sillNose]),[8.4,s.plinthNose]]){
    const [x,,z]=point(u,0,2);let p=makeFoot(x,meshGroundHeight(foot,x,z),z,Math.atan2(inward.x,-inward.z));
    for(let i=0;i<240;i++)p=stepFoot(foot,p,{throttle:1,steer:0,brake:0,actions:0},[],[]);
    const out=-(p.x-s.north[0])*s.axis[1]+(p.z-s.north[1])*s.axis[0];
    assert.ok(Math.abs(out-(nose+.35))<.015);
  }
});

test('forecourt support and planar concrete grain follow the complete sloped native mesh',()=>{
  const front=createPierFifteenWing();front.updateWorldMatrix(true,true);
  try{
    const surface=front.getObjectByName('Pier 15 museum forecourt concrete'),{position,uv}=surface.geometry.attributes;
    for(let i=0;i<position.count;i++){
      assert.ok(Math.abs(uv.getX(i)-position.getX(i)*1.45)<1e-5);
      assert.ok(Math.abs(uv.getY(i)-position.getZ(i)*1.45)<1e-5);
    }
    for(const u of [.12,1.1,5,9.33,14.7,17.76,18.51])for(const d of [.025,.51,1.31,4.80]){
      const eye=new Vector3(...point(u,9,d)),hit=new Raycaster(eye,new Vector3(0,-1,0),0,9).intersectObject(surface)[0];
      assert.ok(hit);assert.ok(Math.abs(hit.point.y-pierFifteenFloor(eye.x,eye.z))<.00015);
    }
  }finally{front.userData.dispose();}
});
