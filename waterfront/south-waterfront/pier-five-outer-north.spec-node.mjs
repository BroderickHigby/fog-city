import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DoubleSide, Mesh, MeshBasicMaterial, Raycaster, Vector3 } from 'three';
import { makeFoot, stepFoot } from '../../src/sim/foot.ts';
import { meshGroundHeight } from '../../src/sim/world.ts';
import { prepareWorld } from '../world.mjs';
import { Builder } from './models.js';
import { pierFiveNorthFootWorld } from './pier-five-north-foot.mjs';
import { pierFiveLoadingFootWorld } from './pier-five-south-foot.mjs';
import { addPierFiveOuterNorthBay, PIER_FIVE_OUTER_NORTH as bay } from './pier-five-outer-north.js';

const solids=new Builder(),stucco=new Builder(),glass=new Builder(),lighting=new Builder();
const limit=13.045152943480794;
addPierFiveOuterNorthBay({p:(s,y,d)=>[s,y,d],builder:solids,stucco,glass,lighting,from:0,to:limit});
const mat=new MeshBasicMaterial({side:DoubleSide});
const drawn=[solids,stucco,glass,lighting].map(({p,c})=>({p,c})); // (geometry() lets a builder's own lists go: ../spent-lists.mjs)
const [wall,body,sheets]=[stucco,solids,glass].map(b=>new Mesh(b.geometry(),mat));

test('the terminal west wall has two raised divided sashes and four separately punched upper windows',()=>{
  assert.equal(glass.triangles,12);
  assert.equal(glass.pierAlpha.length,glass.p.length/3);
  const close=(v,n)=>assert.ok(Math.abs(v-n)<.0001,`expected ${n}, found ${v}`);
  const cast=(s,y,dir)=>new Raycaster(new Vector3(s,y,0),new Vector3(...dir).normalize());
  for(const [i,[l,r]] of [...bay.lower,...bay.upper].entries()){
    const upper=i>=2,y=upper?6.44:2.20,d=upper?bay.upperGlass:bay.windowGlass;
    const s=l+(r-l)*.40;
    const center=cast(s,y,[0,0,-1]);
    close(center.intersectObject(sheets)[0].point.z,d);
    assert.equal(center.intersectObject(wall).length,0);
    assert.ok(center.intersectObject(body)[0].point.z<d-.18);
    for(const dir of [[.7,0,-1],[-.7,0,-1],[.25,.16,-1],[-.35,-.10,-1]]){
      const ray=cast(s,y,dir),panel=ray.intersectObject(sheets)[0];
      assert.ok(panel,'glazing is present under a change in camera angle');
      const nearest=ray.intersectObjects([body,wall])[0];
      assert.ok(nearest,'solid linings close each oblique sightline');
    }
    const below=new Raycaster(new Vector3(s,upper?5.8:.56,.6),new Vector3(0,0,-1));
    close(below.intersectObject(wall)[0].point.z,0);
  }
  for(const buffer of drawn){
    assert.equal(buffer.p.length,buffer.c.length);
    for(let j=0;j<buffer.p.length;j+=3)assert.ok(buffer.p[j]>=0 && buffer.p[j]<=limit);
  }
  assert.ok(lighting.p.length>0);
  for(let j=0;j<lighting.p.length;j+=3)assert.ok(lighting.p[j+2]<bay.upperGlass);
});

test('the walking shell meets both sill noses and retains masonry between the windows',()=>{
  const read=name=>readFileSync(new URL('../../public/tiles/sf/'+name,import.meta.url));
  const {world}=prepareWorld(read('world.colliders.bin'),JSON.parse(read('roads.json')),JSON.parse(read('boundary.json')));
  const south=pierFiveLoadingFootWorld(world),foot=pierFiveNorthFootWorld(south);
  const ax=-258.55,az=-336.22,length=Math.hypot(39.02,54.01),tx=39.02/length,tz=54.01/length;
  function stop(w,s){
    const x=ax+tx*s-tz*1.65,z=az+tz*s+tx*1.65;
    let p=makeFoot(x,meshGroundHeight(world,x,z),z,Math.atan2(tz,tx));
    for(let i=0;i<240;i++)p=stepFoot(w,p,{throttle:1,steer:0,brake:0,actions:0},[],[]);
    assert.ok(p.grounded);
    return -(p.x-ax)*tz+(p.z-az)*tx;
  }
  for(const [l,r] of bay.lower)for(const s of [l+.24,(l+r)/2,r-.24])
    assert.ok(Math.abs(stop(foot,s)-(.35+bay.sillNose))<.018);
  for(const s of [.62,2.5,6.8,11.40,12.62,16.6,24,60.25])
    assert.ok(Math.abs(stop(foot,s)-stop(south,s))<1e-7);
  assert.equal(pierFiveNorthFootWorld(foot),foot);
  assert.equal(foot.tiles,world.tiles);
});
