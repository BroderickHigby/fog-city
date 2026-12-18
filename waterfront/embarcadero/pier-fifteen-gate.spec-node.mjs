import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {Group,Raycaster,Vector3} from 'three';
import {createTileLoader} from '../../src/render/gltf-loader.ts';
import {createSharedMaterials} from '../../src/render/materials.ts';
import {createNightMaterials} from '../../src/render/props.ts';
import {TileStreamer} from '../../src/render/tile-streamer.ts';
import {makeFoot,stepFoot} from '../../src/sim/foot.ts';
import {meshGroundHeight} from '../../src/sim/world.ts';
import {prepareWorld} from '../world.mjs';
import {createPierWingTile} from './pier-wing-tile.mjs';
import {gate as s,gateCut,gateRelief,gateFootWorld,gatePoint as point,gateFloor} from './pier-fifteen-gate-site.mjs';
import {createPierFifteenGate} from './pier-fifteen-gate.js';

const read=file=>readFileSync(new URL('../../public/tiles/sf/'+file,import.meta.url)),
  survey=JSON.parse(read(s.tile+'.collider.json')),manifest=JSON.parse(read('manifest.json')).tiles.find(t=>t.id===s.tile);
const inward=new Vector3(s.axis[1],0,-s.axis[0]);
for(const packed of [true,false])test((packed?'packed':'fallback')+' cuts exactly the central pavilion and draws one historic entrance',async()=>{
  const layer=createPierWingTile(createPierFifteenGate,{planCut:gateCut,deferCut:true,mountRelief:gateRelief}),bytes=read(s.tile+'.glb');
  let ready=0;
  const stream=new TileStreamer({parent:new Group(),materials:createSharedMaterials(),night:createNightMaterials(),
    manifest:{world:'sf',tiles:[packed?manifest:{...manifest,glb:null}]},base:'/',ground:()=>3.5,roads:null,
    colliders:new Map([[s.tile,survey]]),radius:100,glbRetryMs:0,
    loadGltf:()=>createTileLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength),''),
    prepareBuildingGeometry(id,geo,matrix,group){
      const range=geo.userData.fcBuildings?.find(([name])=>name===s.building);
      if(!range)return;
      const ix=geo.getIndex(),before=ix.array.slice();layer.prepare(id,geo,matrix,group);
      group.userData.check=()=>{
        const edits=[];for(let i=0;i<ix.count;i+=3)if(ix.getX(i+1)!==before[i+1]||ix.getX(i+2)!==before[i+2])edits.push(i);
        assert.deepEqual(edits,[range[1]+s.edge*6,range[1]+s.edge*6+3]);
      };
    },
    onReady(group){layer.mount(group);layer.mount(group);group.userData.check();group.updateWorldMatrix(true,true);
      const front=group.getObjectByName('Pier 15 central entrance pavilion');assert.ok(front);
      const hits=(u,y)=>new Raycaster(new Vector3(...point(u,y,2)),inward,.001,6).intersectObjects(front.children);
      for(const u of [6.35,8.77,11.25]){const ray=hits(u,5.31);
        assert.match(ray[0].object.name,/glazing/);assert.ok(Math.abs(ray[0].distance-2-s.leaf)<.003);
        assert.ok(ray.some(h=>h.object.name.includes('vestibule')&&h.distance>3.8));}
      for(const u of [1.46,s.length-1.46]){const ray=hits(u,5.4);assert.match(ray[0].object.name,/glazing/);assert.ok(ray[0].distance>2.18);}
      assert.match(hits(s.center+.15,9.49)[0].object.name,/marbled lunette/);assert.match(hits(s.center,16.52)[0].object.name,/plaster/);
      assert.equal(front.children.filter(m=>m.name.includes('PIER 15 lettering')).length,1);
      layer.setNight(.9);assert.ok(front.getObjectByName('Pier 15 gate vestibule ceiling practicals').material.emissiveIntensity>2);
      // Neither lower edge of the restored pavilion may skin over an existing
      // return. Probe within both original connectors at foot, eye and cornice.
      const building=survey.buildings.find(b=>b.id===s.building);
      for(const index of [15,17]){
        const a=building.footprint[index],b=building.footprint[index+1],len=Math.hypot(b[0]-a[0],b[1]-a[1]);
        const du=(b[0]-a[0])/len,dz=(b[1]-a[1])/len,direction=new Vector3(dz,0,-du);
        for(const f of [.23,.50,.77])for(const y of [3.87,4.34,4.90,5.35,6.45,7,8.35,10.55]){
          const o=new Vector3(a[0]+f*(b[0]-a[0])-dz*2.6,y,a[1]+f*(b[1]-a[1])+du*2.6);
          const h=new Raycaster(o,direction,0,2.615).intersectObjects(front.children);
          assert.ok(!h.length,'extra facing on connector '+index+' at '+f+' / '+y);
        }
      }
      const stucco=front.getObjectByName('Pier 15 gate sculpted mineral plaster').geometry.attributes.position;
      for(let i=0;i<stucco.count;i+=3){
        const ps=[i,i+1,i+2],xs=ps.map(j=>stucco.getX(j)),ds=ps.map(j=>stucco.getZ(j));
        if(ps.every(j=>stucco.getY(j)>=s.spring)||!xs.every(x=>Math.abs(Math.abs(x-s.center)-s.radius)<.00001))continue;
        assert.ok(Math.max(...ds)<=.235,'a rectangular masonry end coincides with the rounded jamb');
      }
      const n=front.children.length;let released=0;for(const m of front.children)m.geometry.addEventListener('dispose',()=>released++);
      layer.unload(group);assert.equal(released,n);ready++;
    }});
  try{for(let i=0;i<6000;i++){stream.update(...s.north,40);if(stream.settled())break;await new Promise(r=>setTimeout(r,5));}assert.equal(ready,1);}
  finally{stream.dispose();}
});
test('four walking approaches contact the drawn door bank, side doors, and stone base',()=>{
  const {world}=prepareWorld(read('world.colliders.bin'),JSON.parse(read('roads.json')),JSON.parse(read('boundary.json')));
  const foot=gateFootWorld(world);assert.notEqual(foot,world);assert.equal(gateFootWorld(foot),foot);
  for(const [u,depth] of [[1.62,s.sideLeaf-.074],[6.8,s.leaf-.05],[s.length-1.62,s.sideLeaf-.074],[3.25,-.07]]){
    const [x,,z]=point(u,0,2.5);let f=makeFoot(x,meshGroundHeight(foot,x,z),z,Math.atan2(inward.x,-inward.z));
    for(let i=0;i<260;i++)f=stepFoot(foot,f,{throttle:1,steer:0,brake:0,actions:0},[],[]);
    const d=(f.x-s.north[0])*inward.x+(f.z-s.north[1])*inward.z;
    assert.ok(Math.abs(d-(depth-.35))<.045,JSON.stringify({u,depth,actual:d}));assert.ok(f.grounded);
  }
});
test('the recessed threshold and forecourt follow the foot support into each doorway',()=>{
  const {world}=prepareWorld(read('world.colliders.bin'),JSON.parse(read('roads.json')),JSON.parse(read('boundary.json')));
  const ground=(x,z)=>meshGroundHeight(world,x,z),front=createPierFifteenGate(ground);front.updateWorldMatrix(true,true);
  const mesh=front.getObjectByName('Pier 15 gate forecourt paving');
  try{for(const u of [1.62,6,9.4,12,16.61])for(const o of [-1,-.2,.5,1.72,3.58]){
    const p=new Vector3(...point(u,8,o)),h=new Raycaster(p,new Vector3(0,-1,0),0,10).intersectObject(mesh)[0];
    assert.ok(h);assert.ok(Math.abs(h.point.y-gateFloor(p.x,p.z,ground))<.026);
  }}finally{front.userData.dispose();}
});
