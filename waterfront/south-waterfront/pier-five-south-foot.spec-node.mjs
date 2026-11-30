import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DoubleSide, Mesh, MeshBasicMaterial, Raycaster, Vector3 } from 'three';
import { makeFoot, stepFoot } from '../../src/sim/foot.ts';
import { circleBlockedBand, meshGroundHeight } from '../../src/sim/world.ts';
import { prepareWorld } from '../world.mjs';
import { Builder } from './models.js';
import { addPierFiveLoadingBay } from './pier-five-south.js';
import { pierFiveLoadingFootWorld } from './pier-five-south-foot.mjs';
import { pierThreeNorthFootWorld } from './pier-three-north-foot.mjs';
import { pierHalfPassageFootWorld } from './pier-half-passage-foot.mjs';

const read=name=>readFileSync(new URL('../../public/tiles/sf/'+name,import.meta.url));
const {world}=prepareWorld(read('world.colliders.bin'),JSON.parse(read('roads.json')),JSON.parse(read('boundary.json')));
const prior=pierThreeNorthFootWorld(pierHalfPassageFootWorld(world)),foot=pierFiveLoadingFootWorld(prior);
const ax=-258.55,az=-336.22,ex=-219.53,ez=-282.21,length=Math.hypot(ex-ax,ez-az);
const ux=(ex-ax)/length,uz=(ez-az)/length;
const point=(s,d)=>[ax+ux*s-uz*d,az+uz*s+ux*d];
const depth=p=>-(p.x-ax)*uz+(p.z-az)*ux;
const solid=(w,s,d,r=.02,lo=3.3,hi=4.5)=>circleBlockedBand(w,...point(s,d),r,lo,hi);
const heldTicks=(w,p,n)=>{
  for(let i=0;i<n;i++)p=stepFoot(w,p,{throttle:1,steer:0,brake:0,actions:0},[],[]);
  return p;
};
function approach(w,s) {
  const [x,z]=point(s,1.5);
  return heldTicks(w,makeFoot(x,meshGroundHeight(world,x,z),z,Math.atan2(uz,ux)),200);
}

test('a held walk reaches the drawn closed loading rail and both masonry jambs',()=>{
  const builder=new Builder();
  const bayWidth=length*.325/1.66,from=length-bayWidth;
  addPierFiveLoadingBay({p:(s,y,d)=>[s,y,d],builder,from,to:length});
  const mesh=new Mesh(builder.geometry(),new MeshBasicMaterial({side:DoubleSide}));
  for(const s of [57.3,60.25,63.3]) {
    const ray=new Raycaster(new Vector3(s,.95,1.5),new Vector3(0,0,-1));
    const hit=ray.intersectObject(mesh)[0];
    assert.ok(hit && Math.abs(hit.point.z+.479)<.002);
    const actor=approach(foot,s),unchanged=heldTicks(foot,actor,120);
    assert.ok(actor.grounded);
    assert.ok(Math.abs(depth(actor)-hit.point.z-.35)<.022,`service leaf reached at ${s}: ${depth(actor)}`);
    assert.ok(Math.hypot(unchanged.x-actor.x,unchanged.z-actor.z)<.025);
  }
  for(const s of [56.30,64.22]){
    const actor=approach(foot,s);
    assert.ok(actor.grounded && depth(actor)>.22,`the jamb stops the player's radius at ${s}: ${depth(actor)}`);
  }
  assert.ok(Math.abs(depth(approach(world,60.25))-.35)<.02);
  mesh.geometry.dispose();mesh.material.dispose();
});

test('the recess holds its closed leaf, two returns and the overhead stone',()=>{
  assert.equal(solid(foot,60.25,-.20),false);
  assert.equal(solid(foot,60.25,-.52),true);
  assert.equal(solid(foot,56.4,-.20),true);
  assert.equal(solid(foot,56.62,-.20),false);
  assert.equal(solid(foot,64.25,-.20),true);
  assert.equal(solid(foot,63.96,-.20),false);
  assert.equal(solid(foot,60.25,-.20,.02,8.5,9),true);
  assert.equal(pierFiveLoadingFootWorld(foot),foot);
});

test('the adjacent staff bay, signed arch, north wing, drive gap and car world retain their original contact',()=>{
  for(const s of [3,15,21,33.3,39.2,46.5,49.35,53.6,55.3,65.1,66.7,69,71]) {
    for(const d of [-2,-.55,-.12,.10,.38,.82])
      assert.equal(solid(foot,s,d,.35),solid(prior,s,d,.35),`unchanged at ${s}, ${d}`);
  }
  assert.ok(Math.abs(depth(approach(foot,49.35))-depth(approach(prior,49.35)))<.001);
  assert.equal(solid(world,60.25,-.20),true);
  assert.equal(prior.walkableGround,foot.walkableGround);
  assert.equal(prior.walls,foot.walls);
  assert.equal(prior.tiles,foot.tiles);
});
