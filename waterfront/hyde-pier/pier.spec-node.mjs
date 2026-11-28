import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import * as T from 'three';
import {decodeColliderPack} from '../../src/sim/pack.ts';
import {buildWorld,circleBlockedBand,pointInPolygon} from '../../src/sim/world.ts';
import {addHydePier} from './pier.js';
import {feeHuts,gantry,hydeRampHeight,PIER_DECK,replaceHydePierTile,rampEnds,streetGate,storeBoats} from './pier-site.mjs';
import outboard from './floats.json' with {type:'json'};
import fixed from '../fishermans-wharf/decks.json' with {type:'json'};
const input=decodeColliderPack(readFileSync(new URL('../../public/tiles/sf/world.colliders.bin',import.meta.url))).tiles;
const tiles=input.filter(t=>/^t-(5|6)_-/.test(t.tileId)).map(replaceHydePierTile);
const world=buildWorld(tiles);
const site=addHydePier(new T.Scene(),world);
const gap=(x,z)=>Math.min(1e3,...site.nearby({x,z}).map(o=>Math.hypot(o.x-x,o.z-z)-o.r));
const blocked=(x,z)=>circleBlockedBand(world,x,z,.23,3.55,5.09);
const mix=(a,b,t)=>a.map((v,i)=>v+(b[i]-v)*t);
const height=(x,z)=>hydeRampHeight(x,z)??[...fixed,...outboard].findLast(d=>pointInPolygon(x,z,d.ring))?.top;

test('archival fleet and false survey buildings leave the 2026 slip and small boat yard open',()=>{
  assert.equal(site.replacedBuildings.length,6);
  assert.ok(tiles.every(t=>replaceHydePierTile(t)===t));
  for(const [x,z] of storeBoats)assert.equal(blocked(x,z),false);
  for(const ring of feeHuts){
    const c=ring.reduce(([x,z],[u,v])=>[x+u/4,z+v/4],[0,0]);assert.ok(blocked(...c));
  }
  // Eureka's broadside is visible in the 2025 city aerial. Its 2026 berth
  // has water and no hidden building, body or deck.
  for(const [x,z] of [[-2465,-1559],[-2447,-1551],[-2470,-1567]]){
    assert.equal(height(x,z),undefined);assert.equal(blocked(x,z),false);
  }
  assert.ok(gap(...gantry.center)>1.2);
});

test('Hyde Street entrance closes continuously between the two walls, leaving Jefferson open',()=>{
  const [a,b]=streetGate;
  for(let t=-.48;t<1.32;t+=.0125){
    const [x,z]=mix(a,b,t);assert.ok(blocked(x,z)||gap(x,z)<=.10,'gate gap at '+t);
  }
  for(let t=.16;t<.78;t+=.09){const [x,z]=mix(a,b,t);assert.ok(!blocked(x,z+4)&&gap(x,z+4)>.70)}
});

test('fixed pier, upper landing, sloping walkway and four slip fingers have a continuous footprint',()=>{
  const stops=[...rampEnds,[-2508.5,-1582.5],[-2510,-1580]];
  let previous=.46;
  for(let i=1;i<stops.length;i++)for(let t=0;t<=1;t+=.02){
    const [x,z]=mix(stops[i-1],stops[i],t),y=height(x,z);
    assert.ok(Number.isFinite(y)&&Math.abs(y-previous)<.05,'dry walking surface at '+[x,z]);
    assert.ok(gap(x,z)>.25,'walking clearance at '+[x,z]);previous=y;
  }
  assert.ok(Math.abs(previous-PIER_DECK)<.02);
  const convert=(u,v)=>[-2600+u/8,-1685+v/8];
  for(const p of [[438,346],[470,397],[505,434],[518,503]]){
    assert.equal(height(...convert(...p)),.46);
  }
  for(const p of [[463,364],[479,421],[543,496]])assert.equal(height(...convert(...p)),undefined);
});

test('the distant pier keeps the gate and roof silhouettes when fine rail and siding detail switch off',()=>{
  const lod=site.group.children[0],[near,far]=lod.levels;
  const count=level=>level.object.children[0].geometry.attributes.position.count;
  assert.ok(count(far)<count(near)*.58);
  const camera=new T.PerspectiveCamera();
  site.group.updateMatrixWorld(true);
  for(const [d,visible] of [[4,true],[301,false],[260,false],[210,true]]){
    camera.position.copy(lod.position);camera.position.z+=d;camera.updateMatrixWorld(true);lod.update(camera);
    assert.equal(near.object.visible,visible);assert.equal(far.object.visible,!visible);
  }
  for(const level of [near,far]){
    for(const mesh of level.object.children)assert.ok(mesh.geometry.attributes.position.array.every(Number.isFinite));
    const [x,z]=gantry.center,r=new T.Raycaster();
    const p=new T.Vector3(x-gantry.out[0]*11,PIER_DECK+7.20,z-gantry.out[1]*11);
    r.set(p,new T.Vector3(gantry.out[0],0,gantry.out[1]));
    assert.ok(r.intersectObject(level.object.children[1]).length,'Hyde St. Pier identification at both distances');
  }
});
