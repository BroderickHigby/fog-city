import assert from 'node:assert/strict';
import {readFileSync as read} from 'node:fs';
import {test} from 'node:test';
import * as T from 'three';
import {decodeColliderPack} from '../../src/sim/pack.ts';
import {buildWorld,circleBlockedBand} from '../../src/sim/world.ts';
import {addHaslettWarehouse} from './visitor.js';
import {WAREHOUSE,TOWER,replaceHaslettTile,location} from './visitor-site.mjs';
const tiles=decodeColliderPack(read(new URL('../../public/tiles/sf/world.colliders.bin',import.meta.url))).tiles;
const source=tiles.find(t=>t.buildings.some(b=>b.id===WAREHOUSE));
const mt=replaceHaslettTile(source),world=buildWorld([mt]),old=buildWorld([source]);
const blocked=(world,l,z,y0,y1)=>circleBlockedBand(world,...location(l,z),.20,y0,y1);
test('surveyed lightwell is open above the courtyard floor, with the four solid wings protected',()=>{
 assert.ok(blocked(old,26,42,14,15));assert.equal(blocked(world,26,42,14,15),false);
 assert.ok(blocked(world,26,42,7.0,7.40));
 for(const p of [[12,42],[38,42],[25,13],[26,76]])assert.ok(blocked(world,...p,11,12));
 assert.equal(blocked(world,26,42,19.7,21.4),false);
 assert.equal(blocked(world,5.46,-.84,4.0,5.9),false);
 assert.equal(blocked(world,-.93,15,5.4,6.2),false);
 assert.equal(replaceHaslettTile(mt),mt);
});
test('raw and transformed world references suppress both original survey meshes; static LOD keeps the perimeter',()=>{
 const ids=[WAREHOUSE,TOWER];for(const w of [old,world]){
  const built=addHaslettWarehouse(new T.Scene(),w);
  assert.deepEqual(built.replacedBuildings.map(b=>b.id).sort(),ids.toSorted());
  const [n,f]=built.group.children;const [x,z]=location(27,42);
  for(const [dist,near] of [[30,true],[330,false],[241,false],[210,true],[242,true]]){
   built.update(new T.Vector3(x+dist,12,z));assert.equal(n.visible,near);assert.equal(f.visible,!near);
  }
  for(const g of built.group.children)for(const mesh of g.children){assert.ok(mesh.geometry.attributes.position.array.every(Number.isFinite));}
 }
 const emp=addHaslettWarehouse(new T.Scene(),{tiles:[]});assert.deepEqual(emp.replacedBuildings,[]);emp.update(new T.Vector3());
});
