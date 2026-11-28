import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import * as T from 'three';
import {decodeColliderPack} from '../../src/sim/pack.ts';
import {buildWorld,circleBlockedBand,meshGroundHeight} from '../../src/sim/world.ts';
import {RESTAURANT,BOX_OFFICE,local,replaceFranciscanTile} from './franciscan-site.mjs';
import {addFranciscan} from './franciscan.js';
const pack=readFileSync(new URL('../../public/tiles/sf/world.colliders.bin',import.meta.url));
const tiles=decodeColliderPack(pack).tiles.filter(t=>t.buildings.some(b=>b.id===RESTAURANT||b.id===BOX_OFFICE));
const updated=buildWorld(tiles.map(replaceFranciscanTile)),raw=buildWorld(tiles);
function walk(w,p){
 const [x,z]=local(...p),floor=Math.max(1.2,meshGroundHeight(w,x,z));
 return circleBlockedBand(w,x,z,.28,floor+.28,floor+1.7);
}
test('open areas under the entrance canopy and fleet tripod are distinct from the shops and lift',()=>{
 for(const point of [[-5.95,12.85],[-40.68,-9.16]]){
  assert.ok(walk(raw,point));
  assert.equal(walk(updated,point),false);
 }
 for(const point of [[-3.5,12.7],[.7,7.80],[17.1,7.9],[-40.92,-3.2],[-43.25,-7.56]])assert.ok(walk(updated,point),'solid at '+point);
 const [x,z]=local(-5.92,12.30);
 assert.ok(circleBlockedBand(updated,x,z,.27,6.06,6.67));
 const [sx,sz]=local(-40.67,-9.47);
 assert.ok(circleBlockedBand(updated,sx,sz,.1,6.50,7.20));
 assert.ok(circleBlockedBand(updated,sx,sz,.1,14.5,15.1));
 assert.equal(circleBlockedBand(updated,sx,sz,.1,16.3,17.0),false);
 for(const p of [[-3.5,15.55],[12.1,11.43],[-37.7,-3.20],[-44.9,-8.4]])assert.equal(walk(updated,p),false);
});
test('only the two original survey hulls are replaced, and the far silhouette survives the transition',()=>{
 const view=addFranciscan(new T.Scene(),updated),[near,far]=view.group.children;
 assert.deepEqual(new Set(view.replacedBuildings.map(b=>b.id)),new Set([RESTAURANT,BOX_OFFICE]));
 for(const b of view.replacedBuildings)assert.ok(tiles.some(t=>t.buildings.includes(b)));
 for(const t of updated.tiles)assert.equal(replaceFranciscanTile(t),t);
 for(const [distance,expect] of [[100,true],[330,false],[264,false],[230,true],[262,true]]){
  view.update(new T.Vector3(-1865+distance,7,-1510));
  assert.equal(near.visible,expect);assert.equal(far.visible,!expect);
 }
 const tris=g=>g.children.reduce((tot,m)=>tot+m.geometry.attributes.position.count/3,0);
 assert.ok(tris(far)<525);assert.ok(tris(near)>2*tris(far));
});
