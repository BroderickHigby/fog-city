import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import * as T from 'three';
import {decodeColliderPack} from '../../src/sim/pack.ts';
import {buildWorld,circleBlockedBand} from '../../src/sim/world.ts';
import {addPier45Sheds} from './sheds.js';
import {sourceIds,outlines,frontFrame,replacePier45ShedsTile,dPoint} from './sheds-site.mjs';

const ids=new Set(Object.values(sourceIds));
const all=decodeColliderPack(readFileSync(new URL('../../public/tiles/sf/world.colliders.bin',import.meta.url))).tiles;
// The tile holding the long polygons and the tile carrying the Taylor frontage surface differ.
const tiles=all.filter(t=>t.tileId==='t-4_-4'||t.buildings.some(b=>ids.has(b.id)));
const world=buildWorld(tiles.map(replacePier45ShedsTile));
const front=frontFrame(outlines.A).point;
const hit=(point,feet,head)=>circleBlockedBand(world,point[0],point[2],.26,feet,head);

test('the open half of the museum alcove is walkable up to its back wall and covered overhead',()=>{
  for(const x of [-6.5,-3,-.61])for(let d=.20;d<=5.3;d+=.3)assert.equal(hit(front(x,0,d),2.6,4.3),false);
  assert.ok(hit(front(-3,0,3),8.2,9.1));
  assert.ok(hit(front(-3,0,6.8),2.6,4.3));
  assert.ok(hit(front(3.4,0,2.1),2.6,4.3));
  assert.ok(hit(frontFrame(outlines.B).point(0,0,3),2.6,4.3));
});

test('the burned C footprint and former midpoint tower are clear; the lookout occupies D’s outshore end',()=>{
  assert.equal(hit([-2177,0,-1695],2,5),false);
  assert.equal(hit([-2274,0,-1703],13,14),false);
  assert.ok(hit(dPoint(189,0,13),13,14.2));
  for(const tile of world.tiles)assert.equal(replacePier45ShedsTile(tile),tile);
});

test('all replaced footprints are passed to city streaming and the shared material stays stable through its distance switch',()=>{
  const {group,replacedBuildings,update}=addPier45Sheds(new T.Scene(),world);
  assert.deepEqual(new Set(replacedBuildings.map(b=>b.id)),ids);
  const [near,far]=group.children;
  assert.equal(near.material,far.material);
  assert.ok(far.geometry.attributes.position.count<near.geometry.attributes.position.count*.30);
  for(const m of [near,far]){
    for(const attr of ['position','normal','color','uv']){
      const a=m.geometry.attributes[attr];assert.equal(a.count,m.geometry.attributes.position.count);assert.ok(a.array.every(Number.isFinite));
    }
  }
  for(const [x,expected] of [[-1961,true],[-1445,false],[-1511,false],[-1575,true],[-1511,true]]){
    update({x,y:7,z:-1536});assert.equal(near.visible,expected);assert.equal(far.visible,!expected);
  }
});
