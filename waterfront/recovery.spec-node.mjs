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

test('a reset puts the car in the lane that goes its own way; on a one-way street there is only that way', () => {
  const street={name:'Polk St',kind:'residential',widthM:10,lanes:2,oneway:false,points:[[0,0],[0,-100]]}, world=buildWorld([]);
  const reset=(edge,heading)=>recoveryPose({x:4,z:-50,heading},{edges:[edge]},world,()=>0,()=>[]);
  const north=reset(street,.6); assert.ok(Math.abs(north.heading)<1e-6); assert.ok(Math.abs(north.x-1.6)<1e-6);
  const south=reset(street,-2.6); assert.ok(Math.abs(Math.abs(south.heading)-Math.PI)<1e-6); assert.ok(Math.abs(south.x+1.6)<1e-6); assert.ok(Math.abs(south.z+50)<1e-6);
  for (const heading of [.6,-2.6]) assert.ok(Math.abs(reset({...street,oneway:true},heading).heading)<1e-6);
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

test('a ride-along cab and a traffic car that wait for each other are rescued after 20 s, other waits are not', async () => {
  const {createStandoffMonitor,facedByTraffic,STANDOFF_RESCUE_SECONDS}=await import('./recovery.mjs');
  const {DT}=await import('./journey.mjs');
  // (Scott St at Beach St, 2026-12-15: the cab heads north, a car 4.8 m off heads south and waits for it, a queue behind that car)
  const cab={x:-4166.4,z:-424.4,speed:0};
  const facing={active:true,taken:false,wait:'player',state:{x:-4168.4,z:-428.7}};
  const queue={active:true,taken:false,wait:'queue',state:{x:-4169.2,z:-433.3}};
  assert.equal(facedByTraffic(cab,[facing,queue]),true);
  assert.equal(facedByTraffic(cab,[queue]),false);
  assert.equal(facedByTraffic(cab,[{...facing,taken:true}]),false);
  assert.equal(facedByTraffic(cab,[{...facing,state:{x:-4166.4,z:-450}}]),false);
  const monitor=createStandoffMonitor(), ticks=Math.round(STANDOFF_RESCUE_SECONDS/DT);
  let fired=0;
  for (let i=0;i<ticks*3+5;i++) if (monitor.step(cab,'traffic',true,DT)) fired++;
  assert.equal(fired,3);
  // A wait at a light, a queue that is not a standoff, a moving cab: never.
  const quiet=createStandoffMonitor();
  for (let i=0;i<ticks*2;i++) {
    assert.equal(quiet.step(cab,'signal',true,DT),false);
    assert.equal(quiet.step(cab,'traffic',false,DT),false);
    assert.equal(quiet.step({...cab,speed:2},'traffic',true,DT),false);
  }
  // (a standoff that ends before the limit starts the count again)
  const broken=createStandoffMonitor();
  for (let i=0;i<ticks-10;i++) broken.step(cab,'traffic',true,DT);
  broken.step(cab,null,false,DT);
  for (let i=0;i<ticks-10;i++) assert.equal(broken.step(cab,'traffic',true,DT),false);
});
