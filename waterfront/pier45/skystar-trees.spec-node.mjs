import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import * as T from 'three';
import {propsFromStreetDetail} from '../../src/sim/props.ts';
import {FoliageLayer} from '../../src/render/foliage.ts';
import {foliagePlacements} from '../../src/render/street-trees.ts';
import {registerSkyStarTrees,skyStarTrees} from './skystar-trees.mjs';
import {skyStarTreeWells,wharfPlanePrototype} from './skystar-planes.js';
const source=JSON.parse(readFileSync(new URL('../../public/tiles/sf/street-trees.json',import.meta.url)));
const localIds=new Set(skyStarTrees.map(t=>t[0]));
const raw=source.trees.filter(t=>localIds.has(t[0]));
const unrelated=source.trees.find(t=>!localIds.has(t[0]));
const original={...source,trees:[...raw,unrelated]};
const corrected=registerSkyStarTrees(original);
const local=corrected.trees.filter(t=>localIds.has(t[0]));
test('the wheel retains 17 distinct inventory trees and one collision per trunk',()=>{
  const roots=rows=>new Set(rows.map(r=>r.slice(1,3).join(',')));
  assert.equal(roots(raw).size,14);
  assert.equal(roots(local).size,17);
  assert.deepEqual(roots(local.slice(0,14)),roots(raw.slice(0,14)));
  assert.equal(corrected.trees.at(-1),unrelated);
  assert.deepEqual(registerSkyStarTrees(corrected),corrected);
  assert.deepEqual(corrected.classes.slice(0,-1),source.classes);
  const colliders=propsFromStreetDetail({trees:corrected});
  for(const [id,x,z] of local){
    const prop=colliders.find(p=>p.id==='tree:'+id);assert.ok(prop);
    assert.deepEqual([prop.x,prop.z],[x,z]);
  }
});
test('the instanced plane crowns retain their survey spread, original trunk contact and fallen pose in both tiers',()=>{
  const layer=new FoliageLayer(false,wharfPlanePrototype);
  const placements=foliagePlacements(local,corrected.classes,()=>2.1);
  assert.ok(placements.every(t=>t.species===2));
  assert.deepEqual(placements.map(t=>t.widthScale),local.map(r=>r[5]/7.2));
  const place=placements[0];layer.setPlacements('wheel-test',[place]);
  const pose=new T.Matrix4();
  for(const [distance,tier] of [[10,0],[300,1]]){
    layer.update(place.x+distance,place.z);
    const leaves=layer.group.getObjectByName('sf:foliage:2:'+tier+':leaves');
    const bark=layer.group.getObjectByName('sf:foliage:2:'+tier+':bark');
    assert.equal(bark.count,1);assert.equal(leaves.count,1);assert.equal(layer.info.draws,2);
    bark.getMatrixAt(0,pose);
    assert.ok(Math.abs(pose.elements[12]-place.x)<.001);assert.ok(Math.abs(pose.elements[13]-place.y)<.001);
    assert.ok(bark.geometry.boundingBox.min.y<.05);
    assert.ok(leaves.geometry.boundingBox.min.y<4.20);
    assert.ok(Math.abs(leaves.geometry.boundingBox.max.y-6.6)<.001);
    const box=leaves.geometry.boundingBox.getSize(new T.Vector3());
    assert.ok(Math.abs(Math.max(box.x,box.z)-7.2)<.001);
  }
  layer.setOverride((x,z,matrix)=>matrix.clone().multiply(new T.Matrix4().makeRotationZ(.7)));
  layer.update(place.x+300,place.z);layer.group.getObjectByName('sf:foliage:2:1:bark').getMatrixAt(0,pose);
  assert.ok(Math.abs(pose.elements[1])>.1);layer.dispose();
});
test('square plane wells follow the actual grade and their contact shadows sit above the paving',()=>{
  const slope=(x,z)=>3+.005*x-.004*z;
  const wells=skyStarTreeWells(slope);
  for(const [g,h] of [[wells,.045],[wells.getObjectByName('Plane tree contact shadows'),.057]]){
    const a=g.geometry.getAttribute('position');
    for(let i=0;i<a.count;i++)assert.ok(Math.abs(a.getY(i)-slope(a.getX(i)+wells.position.x,a.getZ(i)+wells.position.z)-h)<.001);
  }
});
