import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {Raycaster,Scene,Vector3} from 'three';
import {circleBlocked,circleBlockedBand,groundWater,meshGroundHeight} from '../../src/sim/world.ts';
import {prepareWorld} from '../world.mjs';
import {createMarinaLandmarks} from '../marina-landmarks/index.js';
import {shoreSurface} from './site.mjs';
import {addMunicipalGate,gateStation,municipalPoint as P,municipalSurface,pierHeight as H,pierLength,roundhouse} from './municipal-site.mjs';

const read=name=>readFileSync(new URL('../../public/tiles/sf/'+name,import.meta.url));
const {world,roads}=prepareWorld(read('world.colliders.bin'),JSON.parse(read('roads.json')),JSON.parse(read('boundary.json')));
const marina=createMarinaLandmarks(new Scene(),{world,roads,sites:['municipal-pier'],cars:false});
await marina.ready;
marina.group.updateMatrixWorld(true);
const near=marina.sites['municipal-pier'].main, ray=new Raycaster();
function height(p,group=near){
  ray.set(new Vector3(p[0],30,p[1]),new Vector3(0,-1,0));
  return ray.intersectObject(group,true)[0]?.point.y;
}
test('A continuous 60-foot pile deck spans both offshore tiles and joins the circular head',()=>{
  for(let s=18;s<pierLength;s+=2.1){
    for(const w of [-5,0,5]) assert.ok(Math.abs(height(P(s,w))-H)<.008,'deck at '+s+','+w);
    if(s>39 && s<350)for(const w of [-11.3,11.3])assert.equal(height(P(s,w)),undefined,'water at '+s+','+w);
    if(s>38 && s<366) {
      for(const w of [-16,0,16])assert.ok(meshGroundHeight(world,...P(s,w))<-.5,'water beneath '+s+','+w);
      assert.equal(groundWater(world,...P(s,0)),true);
    }
  }
  assert.ok(height([roundhouse.x,roundhouse.z])>H+5.8);
  assert.ok(Math.abs(height([roundhouse.x+6,roundhouse.z+2])-H)<.01);
  assert.equal(height([roundhouse.x+29,roundhouse.z]),undefined);
});
test('The public apron follows its rendered crossfall; the gate blocks the approach across its full width',()=>{
  for(const w of [-6.8,-3,0,3,6.8]){
    for(const s of [-1,1.6,4.6,8.5,11.8]){
      const p=P(s,w),foot=municipalSurface(...p);
      assert.ok(Math.abs(height(p)-foot.y)<.025,'feet at '+s+','+w);
      assert.deepEqual(foot,shoreSurface(...p));
    }
  }
  for(const w of [-8.8,-2.4,0,3.4,8.8]){
    assert.equal(circleBlocked(world,...P(gateStation,w),.35),true);
    assert.equal(circleBlockedBand(world,...P(gateStation,w),.25,H+.2,H+1.7),true);
    assert.equal(circleBlockedBand(world,...P(gateStation,w),.25,H+4,H+6),false);
  }
  assert.equal(circleBlocked(world,...P(gateStation-3,0),1.0),false);
  assert.equal(municipalSurface(...P(gateStation+2)),null);
  assert.equal(municipalSurface(...P(8,11)),null);
  const tile=addMunicipalGate({tileId:'t-6_-3',buildings:[]});
  assert.equal(addMunicipalGate(tile),tile);
});
test('One distant batch retains the whole crescent, the terminal and clear offshore water',()=>{
  marina.update({x:-1800,z:-470});
  assert.equal(near.visible,false);
  assert.equal(marina.info().draws,1);
  const distant=marina.group.children.find(mesh=>mesh.isMesh && mesh.visible);
  assert.ok(distant,'distant pier batch');
  for(let s=20;s<pierLength;s+=13.11)
    assert.ok(Math.abs(height(P(s),distant)-H)<.02);
  assert.ok(height([roundhouse.x,roundhouse.z],distant)>H+6);
  assert.equal(height(P(94,22),distant),undefined);
});
