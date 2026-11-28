import assert from 'node:assert/strict';
import {test} from 'node:test';
import {Mesh,MeshBasicMaterial,Raycaster,Vector3} from 'three';
import {Kit} from '../marina-landmarks/geometry.js';
import {buildStands} from './stands.js';
import {courtFloor,coveredSkylights,seatingBanks,serviceDrive,standTreads} from './stands-site.mjs';
import {shoreSurface} from './site.mjs';

const at=(ring,u,v)=>{
  const [a,b,c,d]=ring;
  return [0,1].map(i=>(1-v)*(a[i]*(1-u)+b[i]*u)+v*(d[i]*(1-u)+c[i]*u));
};
test('Four west tiers and two eleven-tier east banks leave the recorded open driveway',()=>{
  assert.deepEqual(seatingBanks.map(b=>[b.name,b.rows]),[['West',4],['Center',11],['East',11]]);
  const [a,b,c,d]=serviceDrive;
  assert.ok(Math.abs(Math.hypot(a[0]-b[0],a[1]-b[1])-4.67)<.05);
  assert.ok(Math.hypot(c[0]-d[0],c[1]-d[1])>4.5);
  for(let depth=.02;depth<1;depth+=.05)for(const across of [.1,.5,.9])
    assert.deepEqual(shoreSurface(...at(serviceDrive,across,depth)),{kind:'pavement',y:courtFloor});
});
test('Rendered treads, half-step aisles, skylight covers and the drive agree with walking height',()=>{
  const material=new MeshBasicMaterial(),materials={matte:material,metal:material,ground:material,parkTurf:material};
  const kit=new Kit(materials),detail=new Kit(materials);
  buildStands(kit,detail,()=>2);
  const meshes=[...Object.values(kit.b),...Object.values(detail.b)].filter(b=>b.triangles)
    .map(b=>new Mesh(b.geometry(),material));
  const ray=new Raycaster(new Vector3(),new Vector3(0,-1,0));
  function matches(x,z,y){
    ray.ray.origin.set(x,25,z);
    const hit=ray.intersectObjects(meshes,false)[0];
    assert.ok(hit && Math.abs(hit.point.y-y)<.003,`rendered height at ${x},${z} should be ${y}, got ${hit?.point.y}`);
    assert.ok(Math.abs(shoreSurface(x,z).y-y)<1e-7);
  }
  for(const bank of seatingBanks)for(const {ring,y} of standTreads.get(bank)){
    for(const [u,v] of [[.2,.26],[.48,.75],[.82,.93]])matches(...at(ring,u,v),y);
  }
  matches(...at(serviceDrive,.5,.5),courtFloor);
  assert.equal(coveredSkylights.length,5);
  for(const {ring,y} of coveredSkylights)matches(...at(ring,.26,.72),y);
  for(const mesh of meshes)mesh.geometry.dispose();
  material.dispose();
});
