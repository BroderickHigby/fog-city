import test from 'node:test';
import assert from 'node:assert/strict';
import {createWaterCrash,crashSpawn,waterEntry,respawnNearWater,RESPAWN_DISTANCE} from './water-crash.mjs';

test('the forward or reversing bumper enters water while a high jumper clears it',()=>{
  const wet=(x,z)=>z < 0 ? 0 : null;
  const car={x:0,z:2.22,y:.4,grounded:true,speed:1,heading:0};
  assert(waterEntry(car,1/60,wet));assert(waterEntry({...car,heading:Math.PI,speed:-1},1/60,wet));
  assert.equal(waterEntry({...car,speed:0},1/60,wet),null);
  assert.equal(waterEntry({...car,y:3,grounded:false},1/60,wet),null);
  assert.equal(waterEntry({...car,z:6},1/60,wet),null);
});
test('the first clear inland pose is about forty feet away even with a blocked direct path',()=>{
  const hit={x:3,z:4,heading:0,direction:1};
  const pose=respawnNearWater(hit,(x,z,heading)=>x>3.3?{x,z,heading}:null);
  assert(Math.abs(Math.hypot(pose.x-3,pose.z-4)-12.192)<1e-5);assert(pose.z>4);
  assert.equal(respawnNearWater(hit,()=>null),null);
});
test('a crash returns one spawn and flashes the cab three times, then rearms',()=>{
  const state=createWaterCrash(),hit={},spawn={x:1,z:1};
  assert(state.begin(hit,spawn));assert(!state.begin(hit,spawn));let returns=0,lit=0,wasLit=false;
  for(let i=0;i<140;i++){
    if(state.advance(1/60))returns++;
    const s=state.info(),on=s.phase==='flashing'&&s.visible;if(on&&!wasLit)lit++;wasLit=on;
  }
  assert.equal(returns,1);assert.equal(lit,3);assert.equal(state.info().phase,'driving');assert(state.info().visible);
  assert(state.begin(hit,spawn));state.reset();assert.equal(state.advance(4),null);
});
test('with a fare on, the cab comes back on a street lane; without one, on the first clear pose inland',()=>{
  // (2026-12-15, the on-foot crew at Marina Green: a crash with a rider put the cab on the lawn behind the cars
  // parked along Marina Green Dr, and the drive back to the street touched one: the fare ended at $0)
  const hit={x:0,z:-10,heading:0,direction:1},inland=(x,z,heading)=>({x,z,heading,y:0}),lane={x:30,z:5,heading:1.57,y:0};
  let asked=0;const street=()=>(asked++,lane);
  assert.deepEqual(crashSpawn(hit,inland,street,true),lane);
  const shore=crashSpawn(hit,inland,street,false);
  assert(Math.abs(Math.hypot(shore.x-hit.x,shore.z-hit.z)-RESPAWN_DISTANCE)<1e-9);assert.equal(asked,1,'the street is not looked for without a fare');
  // (no clear street lane: the shore pose; no clear shore pose: the street; neither: no spawn, asked once)
  assert(Math.abs(Math.hypot(...['x','z'].map(k=>crashSpawn(hit,inland,()=>null,true)[k]-hit[k]))-RESPAWN_DISTANCE)<1e-9);
  assert.deepEqual(crashSpawn(hit,()=>null,street,false),lane);
  asked=0;assert.equal(crashSpawn(hit,()=>null,()=>(asked++,null),true),null);assert.equal(asked,1);
});
