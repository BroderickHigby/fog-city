import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DoubleSide, Mesh, MeshBasicMaterial, Raycaster, Vector3 } from 'three';
import { makeFoot, stepFoot } from '../../src/sim/foot.ts';
import { circleBlockedBand, meshGroundHeight } from '../../src/sim/world.ts';
import { prepareWorld } from '../world.mjs';
import { Builder } from './models.js';
import { PIER_FIVE_STAFF as staff, addPierFiveStaffBay } from './pier-five-staff.js';
import { pierFiveLoadingFootWorld } from './pier-five-south-foot.mjs';

const read=name=>readFileSync(new URL('../../public/tiles/sf/'+name,import.meta.url));
const {world}=prepareWorld(read('world.colliders.bin'),JSON.parse(read('roads.json')),JSON.parse(read('boundary.json')));
const foot=pierFiveLoadingFootWorld(world);
const from=44.9756734559084,to=53.585474;
const solids=new Builder(),plaster=new Builder(),glass=new Builder(),lighting={p:[],c:[]};
addPierFiveStaffBay({p:(s,y,d)=>[s,y,d],builder:solids,stucco:plaster,glass,lighting,from,to});
const material=new MeshBasicMaterial({side:DoubleSide});
const drawn=[solids,plaster,glass].map(({p})=>({p})); // (geometry() lets a builder's own lists go: ../spent-lists.mjs)
const [solid,stucco,panes]=[solids,plaster,glass].map(b=>new Mesh(b.geometry(),material));
const ray=(s,y,mesh)=>new Raycaster(new Vector3(s,y,2),new Vector3(0,0,-1)).intersectObject(mesh)[0]?.point.z;
const length=Math.hypot(39.02,54.01),ux=39.02/length,uz=54.01/length;
const point=(s,d)=>[-258.55+ux*s-uz*d,-336.22+uz*s+ux*d];
const depth=p=>-(p.x+258.55)*uz+(p.z+336.22)*ux;

test('the photographed staff window, paired leaves and four upper sashes occupy distinct punched openings',()=>{
  for(const [l,r] of [staff.window,...staff.upper]){
    const x=l+(r-l)*.43,y=l===staff.window[0]?1.84:6.43;
    const sheet=ray(x,y,panes);
    assert.ok(sheet<-.32);
    assert.ok(ray(x,y,stucco)===undefined,'no opaque plaster behind the opening');
    assert.ok(ray(x,y,solid)<sheet,'an actual screen or wall backs the pane');
  }
  const [l,r]=staff.door,center=(l+r)/2;
  assert.ok(ray((l+center)/2,1.06,panes)<-.39,'the taller left vision pane reaches this height');
  assert.equal(ray((center+r)/2,1.06,panes),undefined,'the right leaf is painted metal at that height');
  for(const x of [l+.28,r-.28])assert.ok(Math.abs(ray(x,.71,solid)-staff.doorFace)<.00001);
  for(const x of [50.14,52.94])assert.equal(ray(x,2,stucco),0,'separating piers stay solid');
  for(const mesh of drawn)for(let i=0;i<mesh.p.length;i+=3)
    assert.ok(mesh.p[i]>=from-.00001 && mesh.p[i]<=to+.00001);
});

test('a held player touches the rendered staff sill, both door leaves and handles without crossing the closed threshold',()=>{
  function stop(s){
    const [x,z]=point(s,1.55);
    let p=makeFoot(x,meshGroundHeight(world,x,z),z,Math.atan2(uz,ux));
    for(let i=0;i<320;i++)p=stepFoot(foot,p,{throttle:1,steer:0,brake:0,actions:0},[],[]);
    assert.ok(p.grounded);
    return depth(p);
  }
  const mid=(staff.door[0]+staff.door[1])/2;
  for(const [s,plane] of [[47.75,staff.windowNose],[50.99,staff.doorFace],
    [mid-.128,staff.handleDepth],[mid+.128,staff.handleDepth],[52.19,staff.doorFace]]){
    assert.ok(Math.abs(stop(s)-plane-.35)<.03,`stop at station ${s}: ${stop(s)}`);
  }
  assert.ok(Math.abs(stop(60.25)+.1289)<.01,'accepted loading rail');
  for(const s of [38.5,45,49.35,53.6,66.7,69]){
    for(const d of [-.6,-.18,.10,.52]){
      const collides=w=>circleBlockedBand(w,...point(s,d),.25,3.3,4.6);
      assert.equal(collides(foot),collides(world));
    }
  }
  assert.equal(circleBlockedBand(foot,...point(mid,-.1),.02,7.7,9.1),true,'overhead remains solid');
});
