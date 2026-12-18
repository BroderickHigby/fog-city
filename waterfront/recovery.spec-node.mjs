import test from 'node:test';
import assert from 'node:assert/strict';
import {buildWorld} from '../src/sim/world.ts';
import {recoveryPose} from './recovery.mjs';

test('a stranded cab can recover beyond a local search radius and skips the raised road', () => {
  const street={name:'Marine Drive',kind:'residential',widthM:8,lanes:2,points:[[0,0],[0,100]]};
  const high={...street,name:'US 101',bridge:true,gradeSeparated:true,points:[[190,0],[190,100]]};
  const pose=recoveryPose({x:250,z:20},{edges:[high,street]},buildWorld([]),()=>3,()=>[]);
  assert.ok(pose); assert.ok(Math.abs(pose.x)<3); assert.equal(pose.y,3);
});

test('a stuck ride-along rejoins a clear lane and intentional waits reset its timer', async () => {
  const {createTourStallMonitor,clearTourLane}=await import('./recovery.mjs');
  const {makeRoute}=await import('./route.mjs');
  const {advanceCab,DT,tourInput}=await import('./journey.mjs');
  const {makeCar}=await import('../src/sim/car.ts');
  const route=makeRoute({edges:[{name:'Mason St',width:9,lanes:2,points:[[0,0],[0,-80]]}],districts:[]});
  const world=buildWorld([]), monitor=createTourStallMonitor();
  const furniture=[{x:1.6,z:-25,r:2}];
  let car=makeCar(1.6,-20,0,0), attempts=0;
  for (let tick=0;tick<500;tick++) {
    const pos=route.nearest(car.x,car.z);
    const input=tourInput(route,car,pos,null,10,1.6);
    car=advanceCab(world,car,input,furniture);
    if (monitor.step(car,input.throttle>.3 && input.brake<.05,DT)) {
      const open=clearTourLane(route,pos.s,null,world,()=>0,()=>furniture);
      assert.ok(open);
      car=makeCar(open.x,open.z,open.heading,open.y);
      attempts++;
    }
  }
  assert.equal(attempts,1);
  assert.ok(car.z < -33);
  for (let i=0;i<180;i++) assert.equal(monitor.step(car,false,DT),false);
  for (let i=0;i<100;i++) assert.equal(monitor.step(car,true,DT),false);
  assert.equal(monitor.step(car,false,DT),false);
  for (let i=0;i<100;i++) assert.equal(monitor.step(car,true,DT),false);
  assert.equal(clearTourLane(route,22,null,world,()=>0,()=>[{x:0,z:-32,r:50}]),null);
});
