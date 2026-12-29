import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DoubleSide, Mesh, MeshBasicMaterial, Raycaster, Vector3 } from 'three';
import { makeFoot, stepFoot } from '../../src/sim/foot.ts';
import { circleBlockedBand, meshGroundHeight } from '../../src/sim/world.ts';
import { prepareWorld } from '../world.mjs';
import { Builder } from './models.js';
import { addPierFiveNorthBay, PIER_FIVE_NORTH as bay } from './pier-five-north.js';
import { pierFiveNorthFootWorld } from './pier-five-north-foot.mjs';
import { pierFiveLoadingFootWorld } from './pier-five-south-foot.mjs';

const from=13.045153,to=21.654954;
const solids=new Builder(),stucco=new Builder(),glass=new Builder(),lighting={p:[],c:[]};
addPierFiveNorthBay({p:(s,y,d)=>[s,y,d],builder:solids,stucco,glass,lighting,from,to});
const mat=new MeshBasicMaterial({side:DoubleSide});
const drawn=[solids,stucco,glass,lighting].map(({p,c})=>({p,c})); // (geometry() lets a builder's own lists go: ../spent-lists.mjs)
const [body,wall,panes]=[solids,stucco,glass].map(b=>new Mesh(b.geometry(),mat));
function trace(mesh,s,y,slope=0) {
  const ray=new Raycaster(new Vector3(s,y,0.45),new Vector3(slope,0,-1).normalize());
  return ray.intersectObject(mesh)[0]?.point.z;
}
const close=(v,expected,tol=.001)=>assert.ok(Math.abs(v-expected)<tol,`${v} differs from ${expected}`);
const read=n=>readFileSync(new URL('../../public/tiles/sf/'+n,import.meta.url));
const {world}=prepareWorld(read('world.colliders.bin'),JSON.parse(read('roads.json')),JSON.parse(read('boundary.json')));
const south=pierFiveLoadingFootWorld(world),foot=pierFiveNorthFootWorld(south);
const ax=-258.55,az=-336.22,L=Math.hypot(39.02,54.01),ux=39.02/L,uz=54.01/L;
const point=(s,d)=>[ax+s*ux-d*uz,az+s*uz+d*ux];
const depth=actor=>-(actor.x-ax)*uz+(actor.z-az)*ux;
const horizontalStop=(w,s)=>{
  const [x,z]=point(s,1.55);
  let actor=makeFoot(x,meshGroundHeight(world,x,z),z,Math.atan2(uz,ux));
  for(let i=0;i<270;i++)actor=stepFoot(w,actor,{throttle:1,steer:0,brake:0,actions:0},[],[]);
  assert.ok(actor.grounded);return depth(actor);
};

test('the west face has a raised light, one glazed personnel leaf and four upper windows in sealed reveals',()=>{
  assert.equal(glass.triangles,12);
  assert.equal(glass.pierAlpha.length,glass.p.length/3);
  for(const [index,[l,r]] of [bay.window,bay.door,...bay.upper].entries()){
    const s=l+.41*(r-l),y=index===0?1.78:index===1?.78:6.41;
    const depth=trace(panes,s,y);
    if(index===0)close(depth,bay.windowGlass);
    else assert.ok(depth<-.36 && depth>-.43);
    assert.equal(trace(wall,s,y),undefined);
    assert.ok(trace(body,s,y)<depth,'back wall or shade behind the glass');
    for(const slope of [-.6,.6]){
      const oblique=trace(body,s,y,slope)??trace(wall,s,y,slope);
      assert.ok(Number.isFinite(oblique),'back or jamb closes the oblique view');
    }
  }
  close(trace(wall,14.75,.70),0);
  close(trace(wall,16.63,2.1),0);
  close(trace(body,18.50,1.025),bay.doorFace);
  assert.equal(trace(wall,18.50,1.025),undefined);
  close(trace(body,19.17,1.067),bay.leverFace);
  for(const b of drawn){
    assert.equal(b.p.length,b.c.length);
    for(let i=0;i<b.p.length;i+=3)assert.ok(b.p[i]>=from-.00001 && b.p[i]<=to+.00001);
  }
  for(let i=0;i<lighting.p.length;i+=3){
    assert.ok(lighting.p[i+2]<-.30,'interior light sits behind the glass');
  }
});

test('walkers reach the sill and the single recessed leaf; outer bay, south thresholds, central entrance and vehicles preserve their contact',()=>{
  for(const s of [18.08,18.50,18.92])close(horizontalStop(foot,s),bay.doorFace+.35,.022);
  close(horizontalStop(foot,14.75),bay.sillNose+.35,.022);
  for(const s of [12.55,16.62,20.11,24,33.3,47.75,51.60,60.25]){
    close(horizontalStop(foot,s),horizontalStop(south,s),.00001);
  }
  const blocked=(w,s,d,lo=3.1,hi=4.65)=>circleBlockedBand(w,...point(s,d),.02,lo,hi);
  assert.equal(blocked(foot,18.50,-.18),false);
  assert.equal(blocked(foot,18.50,-.36),true);
  assert.equal(blocked(foot,17.62,-.18),true);
  assert.equal(blocked(foot,19.41,-.18),true);
  assert.equal(blocked(foot,18.50,-.18,7.4,8.6),true);
  assert.equal(blocked(world,18.50,-.18),true);
  assert.equal(pierFiveNorthFootWorld(foot),foot);
  assert.equal(foot.tiles,world.tiles);
});
