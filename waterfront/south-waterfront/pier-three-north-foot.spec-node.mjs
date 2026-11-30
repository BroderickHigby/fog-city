import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { prepareWorld } from '../world.mjs';
import { circleBlockedBand,meshGroundHeight } from '../../src/sim/world.ts';
import { makeFoot,stepFoot } from '../../src/sim/foot.ts';
import { passagePoint,passageLocal } from './pier-half-passage-profile.mjs';
import { pierHalfPassageFootWorld } from './pier-half-passage-foot.mjs';
import { pierThreeNorthFootWorld } from './pier-three-north-foot.mjs';

const read=name=>readFileSync(new URL('../../public/tiles/sf/'+name,import.meta.url));
const {world}=prepareWorld(read('world.colliders.bin'),JSON.parse(read('roads.json')),JSON.parse(read('boundary.json')));
const prior=pierHalfPassageFootWorld(world),foot=pierThreeNorthFootWorld(prior);
const point=(s,d,h)=>{const [x,z]=passagePoint(s,d);return makeFoot(x,meshGroundHeight(world,x,z),z,h);};
const heading=(ds,dd)=>{const [x,z]=passagePoint(0,0),[x2,z2]=passagePoint(ds,dd);return Math.atan2(x2-x,z-z2);};
function walk(on,p,steps) {
  for(let i=0;i<steps;i++)p=stepFoot(on,p,{throttle:1,steer:0,brake:0,actions:0},[],[]);
  return p;
}

test('a held forward approach stops at both projecting sill caps and the hardware of the closed door',()=>{
  for(const [s,expected] of [[25.15,-1.12],[28.6955,-1.12],[34.9775,-.686]]){
    const start=point(s,-2.1,heading(0,1));
    const held=walk(foot,start,200),again=walk(foot,held,120);
    assert.ok(held.grounded);
    assert.ok(Math.abs(passageLocal(held.x,held.z)[1]-expected)<.034);
    assert.ok(Math.hypot(again.x-held.x,again.z-held.z)<.06);
    const previous=walk(prior,start,200);
    assert.ok(passageLocal(previous.x,previous.z)[1]>expected+.15);
  }
});

test('a walker can pass both ways on the ordinary sidewalk without snagging either bay',()=>{
  for(const direction of [-1,1]){
    const s=direction>0?19.9:37.8,start=point(s,-1.30,heading(direction,0));
    const end=walk(foot,start,440);
    assert.ok((passageLocal(end.x,end.z)[0]-s)*direction>17.9);
    assert.ok(Math.abs(passageLocal(end.x,end.z)[1]+1.30)<.02);
    assert.ok(end.grounded);
  }
});

test('the railroad bay, original pavilion, accepted sash, open passage and unedited car world retain their collision',()=>{
  const contact=(w,s,d)=>circleBlockedBand(w,...passagePoint(s,d),.35,3.25,4.60);
  for(const s of [5.5,16.3,19.8,37.9,50.465,72.49,76.22,85.03])
    for(const d of [-1.3,-.9,-.5,-.2,.5,5])assert.equal(contact(foot,s,d),contact(prior,s,d));
  assert.equal(contact(world,25.15,-.75),false);
  assert.equal(contact(foot,25.15,-.75),true);
  assert.equal(prior.walls,foot.walls);
  assert.equal(prior.walkableGround,foot.walkableGround);
});
