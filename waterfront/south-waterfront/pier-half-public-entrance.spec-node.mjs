import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as T from 'three';
import { Builder } from './models.js';
import { createSouthWaterfront } from './index.js';
import { CENTRAL_BULKHEADS } from './sites.mjs';
import { addCentralBulkheads } from './central-bulkheads.js';
import { PIER_HALF_PASSAGE as pass, PIER_HALF_GUARD, passagePoint, passageLocal, passageExitDepth, passageDockStart, passageFloorY } from './pier-half-passage-profile.mjs';
import { prepareWorld } from '../world.mjs';
import { meshGroundHeight } from '../../src/sim/world.ts';

const tiles=new URL('../../public/tiles/sf/',import.meta.url);
const read=name=>fs.readFileSync(new URL(name,tiles));
const json=name=>JSON.parse(read(name));
const {world,roads}=prepareWorld(new Uint8Array(read('world.colliders.bin')),json('roads.json'),json('boundary.json'));
const ground=(x,z)=>meshGroundHeight(world,x,z);
const records=new Map(json('t-1_-1.collider.json').buildings.map(b=>[b.id,b]));
const front=records.get(CENTRAL_BULKHEADS[0]).footprint;
const a=front[0],e=front[8],datum=ground((a[0]+e[0])/2,(a[1]+e[1])/2)-.06;
const solid=new Builder(),glass=new Builder(),stucco=new Builder();
const labels=addCentralBulkheads(solid,records,ground,{p:[],c:[]},solid,{glass,stucco});
const material=new T.MeshBasicMaterial({side:T.DoubleSide});
const [opaque,clear,plaster]=[solid,glass,stucco].map(b=>new T.Mesh(b.geometry(),material));
const inward=new T.Vector3();
const direction=passagePoint(0,1),origin=passagePoint(0,0);
inward.set(direction[0]-origin[0],0,direction[1]-origin[1]).normalize();
function rayFrom(s,d,y,vector=inward,far=Infinity){
  const [x,z]=passagePoint(s,d);
  return new T.Raycaster(new T.Vector3(x,y,z),vector,0,far);
}

test('public passage reaches both the straight and diagonal legs of the original rear wall',()=>{
  for(const s of [pass.left+.25,pass.center-.45,pass.center,pass.right-.25]){
    const end=passageExitDepth(s);
    for(const y of [3.79,4.54,6.49]){
      const ray=rayFrom(s,-1,y,inward,end+1.15);
      assert.equal(ray.intersectObjects([opaque,plaster,clear]).length,0,`through s=${s} y=${y}`);
    }
    for(let d=.28;d<passageDockStart(s)-.04;d+=.35){
      const down=rayFrom(s,d,5.2,new T.Vector3(0,-1,0));
      const floor=down.intersectObject(opaque).find(h=>h.point.y<=4.5);
      assert.ok(floor,'there is a rendered pavement through the passage');
      assert.ok(Math.abs(floor.point.y-passageFloorY(s,d,ground))<.065,'pavement meets the walked grade');
    }
  }
  for(const s of [pass.left-.35,pass.right+.35]){
    const h=rayFrom(s,-1,4.17).intersectObjects([opaque,plaster])[0];
    assert.ok(h&&h.distance<1.12,'permanent jambs flank the route');
    const rear=rayFrom(s,8.1,4.24).intersectObject(opaque)[0];
    assert.ok(rear&&rear.distance<1.15,'original rear return flanks the route');
  }
});

test('the four upper apertures, intervening masonry and separate signed entrance keep their positions',()=>{
  const groups=[];
  for(let s=79.8;s<90.32;s+=.05) {
    const ray=rayFrom(s,-2,datum+7.35);
    const hit=ray.intersectObject(clear)[0];
    if(hit&&hit.distance<2.8) {
      assert.ok(hit.distance>2.25);
      const last=groups.at(-1);
      if(!last||s-last[1]>.061)groups.push([s,s]);else last[1]=s;
    }
  }
  assert.equal(groups.length,4);
  const sign=labels.find(l=>l.text==='PIER 1½');
  const [x,,z]=sign.P(sign.x,sign.y,sign.z);
  assert.ok(Math.abs(passageLocal(x,z)[0]-105.076)<.001);
  for(const s of [79.91,81.42,88.67,90.07]){
    const hit=rayFrom(s,-1,datum+4.11).intersectObject(opaque)[0];
    assert.ok(hit&&hit.distance<1.15,'distant masonry survives when close materials turn off');
  }
  assert.ok(rayFrom(115.32,-1,datum+1.62).intersectObject(clear)[0].distance<1.5,'accepted Lobby Bar remains glazed');
});


test('the corridor ramp ends on the existing public quay and its protected edge',()=>{
  const scene=new T.Scene();
  const sw=createSouthWaterfront(scene,{world,roads,labels:false});
  try {
    const down=new T.Vector3(0,-1,0);
    for(const s of [83.94,pass.center,86.55,87.27]){
      const dock=passageDockStart(s);
      const lastFloor=rayFrom(s,dock-.016,4.35,down).intersectObject(opaque)[0];
      assert.ok(lastFloor&&Math.abs(lastFloor.point.y-3.46)<.009,'ramp reaches the existing dock top');
      const [x,z]=passagePoint(s,dock+.14);
      assert.ok(Math.abs(sw.deckHeight(x,z)-3.46)<.005,'original pier continues behind ramp');
      const ownFloor=rayFrom(s,dock+.14,3.62,down,.27).intersectObject(opaque);
      assert.equal(ownFloor.length,0,'no second floor covers the original pier');
    }
    for(let i=1;i<PIER_HALF_GUARD.length;i++){
      const a=PIER_HALF_GUARD[i-1],b=PIER_HALF_GUARD[i];
      const testRay=rayFrom((a[0]+b[0])/2,(a[1]+b[1])/2,5.1,down,1);
      const top=testRay.intersectObject(opaque)[0];
      assert.ok(top&&Math.abs(top.point.y-4.532)<.006,'surveyed water-edge handrail');
    }
  } finally { sw.dispose(); }
});

test('the concrete floor starts between the jambs, carries the deck UVs and has real contraction joints',()=>{
  const floor=new Builder();
  addCentralBulkheads(new Builder(),records,ground,{p:[],c:[]},new Builder(),{floor,glass:new Builder(),stucco:new Builder()});
  const mesh=new T.Mesh(floor.geometry(),material);
  const down=new T.Vector3(0,-1,0);
  for(const s of [pass.left-.45,pass.left+.02,pass.center,pass.right-.02,pass.right+.45]) {
    for(const d of [-5,-2,-.05]){
      assert.equal(rayFrom(s,d,5,down).intersectObject(mesh).length,0,'preserved sidewalk');
    }
  }
  for(let i=0;i<=11;i++) {
    const s=pass.left+.011+(pass.right-pass.left-.022)*i/11;
    const h=rayFrom(s,.009,5,down).intersectObject(mesh)[0];
    assert.ok(h&&Math.abs(h.point.y-passageFloorY(s,.009,ground))<.024,'street-height seam');
  }
  for(const d of [2.58,5,7.54,10.38]){
    const h=rayFrom(pass.center+.26,d,5.2,down).intersectObject(mesh)[0];
    assert.ok(h&&Math.abs(h.point.y-passageFloorY(pass.center+.26,d,ground)+.007)<.006,'grooved concrete');
  }
  assert.equal(floor.runs.length,1);
  const run=floor.runs[0];assert.equal(run.start,0);assert.equal(run.end,floor.p.length/3);
  assert.ok(Math.abs(Math.hypot(...run.axis)-1)<.0001);
  const scene=new T.Scene(),sw=createSouthWaterfront(scene,{world,roads,labels:false});
  try{
    const deck=scene.getObjectByName('south-waterfront-ferry-deck');
    assert.equal(deck.material.name,'south-waterfront-deck');
    const h=rayFrom(pass.center,3.40,4.7,down).intersectObject(deck)[0];
    assert.ok(h&&h.uv&&Math.abs(h.point.y-passageFloorY(pass.center,3.40,ground))<.025,'normal game concrete draw');
  }finally {sw.dispose();}
});
