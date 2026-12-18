import assert from 'node:assert/strict';
import test from 'node:test';
import { FOOT, makeFoot, stepFoot } from '../../src/sim/foot.ts';
import { circleBlocked, meshGroundHeight, ROOF_STEP_M } from '../../src/sim/world.ts';
import { loadRaceCity } from '../race/field-table.mjs';
import { CLIFF, CLIFF_VIEW, PORCH, cliffFloor, cliffPoint, sutroFloor, sutroWorld } from './site.mjs';

const { world }=await loadRaceCity();
const feet=sutroWorld(world);
const front=CLIFF.halfWidth, toe=front+PORCH.count*PORCH.tread;

test('the Cliff House approach faces the historic hotel and lands on the public path',()=>{
  const [x,,z]=CLIFF_VIEW.eye;
  assert.equal(sutroFloor(x,z),28.8);
  assert.equal(cliffFloor(x,z),null);
  assert.ok(!circleBlocked(feet,x,z,FOOT.radius));
  for(const v of [-2,0,2]) {
    const p=cliffPoint(toe-.001,v);
    assert.ok(Math.abs(cliffFloor(...p)-meshGroundHeight(world,...p))<ROOF_STEP_M);
  }
});

test('walk up, circle the hotel, and descend with grounded feet, leaving the car outside',()=>{
  const input={steer:0,throttle:1,brake:0,actions:0};
  const [x,z]=cliffPoint(toe+1,0);
  let walker=makeFoot(x,meshGroundHeight(world,x,z),z,0);
  for(const [u,v] of [[15.1,0],[15.1,-23.5],[-15.1,-23.5],[-15.1,23.5],[15.1,23.5],[15.1,0],[toe+1,0]]) {
    const [a,b]=cliffPoint(u,v);
    walker.heading=Math.atan2(a-walker.x,walker.z-b);
    const gap=()=>Math.hypot(walker.x-a,walker.z-b);
    for(let tick=0;tick<1500 && gap()>.06;tick++){
      walker=stepFoot(feet,walker,input,[],[],cliffFloor);
      assert.ok(walker.grounded,'drop at '+[walker.x,walker.z]);
    }
    assert.ok(gap()<.07,'cannot reach '+[u,v]);
    if(u<toe) {
      assert.equal(walker.y,CLIFF.y);
      assert.ok(circleBlocked(world,a,b,1));
    }
  }
  for(const [u,v] of [[0,0],[front,5],[-front,0],[0,-25],[toe-1,PORCH.half],[16.5,4]])
    assert.ok(circleBlocked(feet,...cliffPoint(u,v),FOOT.radius));
  assert.equal(cliffFloor(...cliffPoint(toe+1,0)),null);
  assert.equal(cliffFloor(0,0),null);
});
