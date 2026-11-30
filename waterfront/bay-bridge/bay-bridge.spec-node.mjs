import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { correctBayBridge, westPoint, W1, EAST_TOWER } from './bridge.js';
import { RINCON_RESTAURANTS, addRinconRestaurants } from './rincon-restaurants.js';
import { filterLandmarkHulls } from '../../src/render/landmark-mask.ts';
import { SUPPRESS } from '../south-waterfront/sites.mjs';

const publicFile=path=>new URL('../../public/'+path,import.meta.url);
async function glb(path){
 const b=await fs.readFile(publicFile(path));
 return (await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength),'')).scene;
}
async function pierRecords(){
 const records=[];
 for(const id of ['t0_1','t1_1'])records.push(...JSON.parse(await fs.readFile(publicFile('tiles/sf/'+id+'.collider.json'))).buildings);
 return records;
}
test('the imported block over Pier 26 is removed, the mid-bay anchorage stays, and all deck seams have roadway',async()=>{
 const m=await glb('models/bay-bridge-west.glb');
 m.name='landmark:bay-bridge-west';
 const o=westPoint(0,0);m.position.set(...o);m.rotation.y=-40.38*Math.PI/180;m.updateMatrixWorld(true);
 const anch=m.getObjectByName('anchorages');const before=anch.geometry.index.count;
 const info=correctBayBridge(m);m.updateMatrixWorld(true);
 assert.ok(anch.geometry.index.count<before && anch.geometry.index.count>0);
 const p=anch.geometry.attributes.position;
 for(const i of anch.geometry.index.array) assert.ok(-p.getZ(i)>-850&&-p.getZ(i)<-650);
 assert.ok(Math.hypot(info.w1[0]-543,info.w1[2]-708)>105);
 const newMesh=m.getObjectByName('Bay Bridge approaches, tunnel and east crossing');
 assert.ok(info.triangles>1000&&info.triangles<75000); // the stiffening truss and floor system add about 45k
 assert.ok(Array.from(newMesh.geometry.attributes.position.array).every(Number.isFinite));
 const hit=(pos,k,y)=>new T.Raycaster(new T.Vector3(pos[0],y+2,pos[2]),new T.Vector3(0,-1,0),0,4).intersectObjects(k,true).length>0;
 for(const [station,y] of [[-2204,46],[-2202,46],[716,60],[718,60],[831,60],[833,60],[1016,60],[1018,60]]){
   assert.ok(hit(westPoint(station,y),[m],y),'open deck at station '+station);
 }
 assert.ok(hit(EAST_TOWER,[newMesh],160));assert.ok(hit([6360,3.8,-3025],[newMesh],2.2));
 assert.equal(correctBayBridge(m),null);
 assert.equal(correctBayBridge(new T.Group()),null);
});
test('both historic restaurant masses use their shipped footprints and have one visible source from near or far',async()=>{
 const records=await pierRecords(),scene=new T.Group(),{mesh,dispose}=addRinconRestaurants(scene);
 for(const ref of RINCON_RESTAURANTS){
   const b=records.find(r=>r.id===ref.id);assert.deepEqual(ref.footprint,b.footprint);assert.equal(ref.topY,b.topY);
 }
 const far=await glb('tiles/sf/f4_2.glb');far.updateMatrixWorld(true);
 const farMesh=far.getObjectByName('far'),src=farMesh.geometry;let filtered=src;
 const towerIds=SUPPRESS.filter(r=>r.kind==='phantom').map(r=>r.id);
 const hidden=[...RINCON_RESTAURANTS,...records.filter(r=>towerIds.includes(r.id))];
 assert.equal(hidden.length,4);
 for(const r of hidden){
   const next=filterLandmarkHulls(filtered,farMesh.matrixWorld,[r]);assert.ok(next,r.id);
   assert.equal((filtered.index.count-next.index.count)/3,10,r.id);
   if(filtered!==src)filtered.dispose();filtered=next;
 }
 assert.equal(filterLandmarkHulls(filtered,farMesh.matrixWorld,hidden),null);
 assert.equal(scene.children[0],mesh);
 filtered.dispose();dispose();assert.equal(scene.children.length,0);
});

import { approachFrames, approachTraces } from './approach.mjs';
import { trimBayApproachTile } from './approach-render.js';
import { heightOnField } from '../../src/sim/world.ts';
import { roadMeshes } from '../../pipeline/lib/mesh.ts';

test('each landward deck follows its own DataSF trace and clears the Rincon hillside',async()=>{
  const roads=JSON.parse(await fs.readFile(publicFile('tiles/sf/roads.json')));
  const seam=westPoint(-2203,37),bearing=40.38*Math.PI/180,tangent=[Math.sin(bearing),-Math.cos(bearing)];
  const fields=new Map();
  const base=async(x,z)=>{
    const id='t'+Math.floor(x/500)+'_'+Math.floor(z/500);
    if(!fields.has(id))fields.set(id,JSON.parse(await fs.readFile(publicFile('tiles/sf/'+id+'.collider.json'))).ground);
    return heightOnField(fields.get(id),x,z);
  };
  const mesh=new T.Group();
  mesh.name='landmark:bay-bridge-west';
  correctBayBridge(mesh);
  mesh.updateMatrixWorld(true);
  for(const [dir,records] of Object.entries(approachTraces)){
    const frames=approachFrames(dir,seam,tangent);
    for(const [cnn,line] of records){
      const source=roads.edges.find(e=>e.id==='c'+cnn);
      assert.deepEqual(line,dir==='east'?source.points:source.points.toReversed());
      for(const [x,z] of line.filter(p=>p[0]<400)){
        assert.ok(frames.some(f=>Math.hypot(f.p[0]-x,f.p[2]-z)<.002),source.name+' displaced');
      }
    }
    const last=frames.at(-1);
    assert.ok(Math.hypot(last.p[0]-seam[0],last.p[2]-seam[2])<.001);
    assert.equal(+last.p[1].toFixed(2),dir==='east'?37:46);
    let clearance=Infinity;
    for(let i=1;i<frames.length;i++){
      const f=frames[i],prev=frames[i-1];
      assert.ok(Math.abs((f.p[1]-prev.p[1])/(f.s-prev.s))<.055,'excessive longitudinal grade');
      if(f.p[2]<1000||f.p[2]>1500)continue;
      for(const offset of [-f.half*.95,0,f.half*.95]){
        const x=f.p[0]+offset*f.rx,z=f.p[2]+offset*f.rz;
        const hits=new T.Raycaster(new T.Vector3(x,f.p[1]+.25,z),new T.Vector3(0,-1,0),0,.55).intersectObject(mesh,true);
        assert.ok(hits.length,'missing pavement above Rincon at '+[x,z]);
        const surface=hits.at(-1).point.y;
        clearance=Math.min(clearance,surface-(dir==='east'?1.25:1.75)-await base(x,z));
      }
    }
    assert.ok(clearance>5.0,dir+' minimum underside clearance '+clearance);
  }
});

test('only elevated I-80 mainline triangles are removed from mixed GLB batches',async()=>{
  const {edges}=JSON.parse(await fs.readFile(publicFile('tiles/sf/roads.json')));
  const cnns=new Set(Object.values(approachTraces).flat().map(([cnn])=>'c'+cnn));
  for (const [ix,iz] of [[0,2],[-1,3],[-2,3],[-3,4]]){
    const id='t'+ix+'_'+iz,tile=await glb('tiles/sf/'+id+'.glb');
    const freeway=tile.getObjectByName('freeways'),street=tile.getObjectByName('roads').geometry.index;
    const bbox=[ix*500,iz*500,(ix+1)*500,(iz+1)*500];
    const flat={waterAt:()=>false,meshHeightAt:()=>0};
    const mainline=roadMeshes(edges.filter(e=>cnns.has(e.id)),{bbox},flat).freeways;
    const existing=freeway.geometry.index.count;
    const removed=trimBayApproachTile(id,tile);
    assert.equal(removed,mainline.indices.length/3,id+' mainline triangles');
    assert.equal(tile.getObjectByName('roads').geometry.index,street);
    assert.equal(freeway.geometry.index.count,existing-removed*3);
    assert.ok(freeway.geometry.index.count>0,id+' must keep its ramps');
    // Rebuild all other motorways and ramps from the source graph and locate each
    // triangle in the shipped GLB after trimming, allowing the asset's quantization.
    tile.updateMatrixWorld(true);
    const positions=freeway.geometry.getAttribute('position'),world=new T.Vector3();
    const actual=[];
    for(let j=0;j<freeway.geometry.index.count;j+=3){
      let x=0,z=0;
      for(let v=0;v<3;v++){
        world.fromBufferAttribute(positions,freeway.geometry.index.getX(j+v)).applyMatrix4(freeway.matrixWorld);
        x+=world.x/3;z+=world.z/3;
      }
      actual.push([x,z]);
    }
    const others=edges.filter(e=>(e.kind==='freeway'||e.kind==='ramp')&&!cnns.has(e.id));
    const retained=roadMeshes(others,{bbox},flat).freeways;
    assert.equal(retained.indices.length,actual.length*3);
    for(let j=0;j<retained.indices.length;j+=3){
      let x=0,z=0;
      for(let v=0;v<3;v++){
        const k=retained.indices[j+v]*3;x+=retained.positions[k]/3;z+=retained.positions[k+2]/3;
      }
      assert.ok(actual.some(([a,b])=>Math.hypot(a-x,b-z)<.08),'missing ramp or continuing freeway at '+[x,z]);
    }
    assert.equal(trimBayApproachTile(id,tile),0);
  }
});
