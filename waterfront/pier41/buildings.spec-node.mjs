import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import * as T from 'three';
import {decodeColliderPack} from '../../src/sim/pack.ts';
import {buildWorld,circleBlockedBand,meshGroundHeight} from '../../src/sim/world.ts';
import {TERMINAL,SERVICE,terminalPoint,ticketPoint,replacePier41BuildingTile} from './building-records.mjs';
import {addPier41Buildings} from './buildings.js';

const pack=readFileSync(new URL('../../public/tiles/sf/world.colliders.bin',import.meta.url));
const tiles=decodeColliderPack(pack).tiles.filter(t=>t.buildings.some(b=>b.id===TERMINAL||b.id===SERVICE));
const raw=buildWorld(tiles);
const updated=buildWorld(tiles.map(replacePier41BuildingTile));
const body=(world,point)=>{
  const [x,,z]=point,feet=Math.max(2.92,meshGroundHeight(world,x,z));
  return circleBlockedBand(world,x,z,.33,feet+.2,feet+1.9);
};

test('bayside passage is walkable below the upper floor and the service, ticket and main buildings stay solid',()=>{
  assert.ok(body(raw,terminalPoint(16.90,0,-6)));
  for(const u of [14.2,16.9,19.6]){
    for(let v=1;v>=-19;v-=.30)assert.equal(body(updated,terminalPoint(u,0,v)),false,'blocked at '+[u,v]);
  }
  for(const [u,v] of [[7,-5],[27,-5],[36,.8],[27,6]])assert.ok(body(updated,terminalPoint(u,0,v)));
  const [x,,z]=terminalPoint(16.9,0,-8);
  assert.ok(circleBlockedBand(updated,x,z,.33,7.3,8.6));
  assert.ok(body(updated,ticketPoint(0,0,0)));
  assert.equal(body(updated,ticketPoint(.2,0,3.5)),false);
  assert.ok(body(updated,[-1601,0,-1497.3]));
  assert.equal(circleBlockedBand(updated,-1601,-1497.3,.25,7.14,7.61),false);
});

test('the render override retains the two original survey solids and swaps to the static distant mesh with hysteresis',()=>{
  const out=addPier41Buildings(new T.Scene(),updated);
  const expected=tiles.flatMap(t=>t.buildings).filter(b=>b.id===TERMINAL||b.id===SERVICE);
  assert.equal(out.replacedBuildings.length,2);
  for(const b of expected)assert.ok(out.replacedBuildings.includes(b));
  for(const tile of updated.tiles)assert.equal(replacePier41BuildingTile(tile),tile);
  const [near,far]=out.group.children;
  for(const [distance,showNear] of [[420,true],[530,false],[475,false],[430,true],[495,true]]){
    out.update(new T.Vector3(-1576+distance,7,-1487));
    assert.equal(near.visible,showNear);
    assert.equal(far.visible,!showNear);
  }
  assert.equal(far.children.length,1);
  assert.ok(far.children[0].geometry.attributes.position.count/3<300);
});
