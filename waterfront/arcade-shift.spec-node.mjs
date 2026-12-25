import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {makeCar} from '../src/sim/car.ts';
import {stepReferenceDriving} from '../src/sim/reference-driving.ts';
import {createBodyFilter} from './driving-pose.mjs';
import {createBreakableProps} from './breakable-props.mjs';
import {prepareWorld} from './world.mjs';
import {randomStart,spawnCab,tourInput} from './journey.mjs';

const load = file => fs.readFileSync(new URL('../public/tiles/sf/'+file,import.meta.url));
const {route,world}=prepareWorld(load('world.colliders.bin'),JSON.parse(load('roads.json')),JSON.parse(load('boundary.json')));
const contact={capacity:[3,3,3,3],halfTrack:.77,yawK2:1.6,serviceBrake:true};
function drive(seconds,control,tune,initial={}) {
  let car={...makeCar(0,0,0), ...initial};
  for(let tick=0;tick<Math.round(60*seconds);tick++)
    car={...car,...stepReferenceDriving(car,{steer:0,brake:0,throttle:1,actions:0,...control},1,0,0,25,{...contact,...tune})};
  return car;
}
test('waterfront gas accelerates quicker, kickdown opens a higher speed range, and a directed handbrake slides',()=>{
  const regular=drive(10,{},{}).speed;
  const taxi=drive(10,{},{arcadeCab:true}).speed;
  const boost=drive(10,{},{arcadeCab:true,kickdown:true}).speed;
  assert(taxi>regular*1.2 && boost>taxi*1.1);
  const slide=drive(.6,{brake:1,steer:1},{arcadeCab:true,serviceBrake:false},{speed:16});
  const stop=drive(.6,{brake:1,steer:1},{arcadeCab:true},{speed:16});
  assert(slide.grip<.2 && Math.abs(slide.lateral)>Math.abs(stop.lateral)+.5);
  console.log('Flat road, 10 seconds (mph)',[regular,taxi,boost].map(s=>Math.round(s*2.237)));
});
test('a curb seam damps the visible chassis and preserves all four wheel heights',()=>{
  const filter=createBodyFilter(),car={speed:18,y:3,pitch:0,roll:0};
  const springs={offset:0,pitch:0,roll:0,wheels:[0,0,0,0]};
  filter.apply(car,springs,1/60);
  const shock={offset:.08,pitch:.04,roll:.025,wheels:[.16,0,0,0]};
  const filtered=filter.apply(car,shock,1/60);
  // (under half of the seam: the body gives way once the wheel is at the end of its travel, driving-pose.mjs TRAVEL)
  assert(filtered.offset<.03 && filtered.pitch<.018 && filtered.roll<.016);
  assert.deepEqual(filtered.wheels,shock.wheels);
});
test('new shifts choose many road locations, avoid occupied spawns and keep fixed views reproducible',()=>{
  const stations=new Set();
  for(let seed=1;seed<=40;seed++) {
    const s=randomStart(world,route,()=>false,()=>seed/41);
    assert(s>=24 && s<route.length-215);
    stations.add(s);
  }
  assert(stations.size>20);
  const blocked=route.at([...stations][0],route.lane([...stations][0]));
  const alternative=randomStart(world,route,(x,z)=>Math.hypot(x-blocked.x,z-blocked.z)<8,()=>1/41);
  assert(Math.abs(alternative-[...stations][0])>8);
  assert.deepEqual(spawnCab(world,route,24),spawnCab(world,route,24));
});
test('struck trees and signs topple once, clear the standing obstacle and restore on a new shift',()=>{
  const props=createBreakableProps(), captured=[];
  props.attach({topple:(prop,dx,dz)=>{captured.push([prop.id,dx,dz]);return true;},reset:()=>{}});
  for(const kind of ['tree','sign']){
    const prop={kind,id:kind,x:0,z:0,r:.1,mass:100,breakSpeed:6};
    assert(!props.obstacle(prop,{speed:2,lateral:0}).body);
    assert.equal(props.obstacle(prop,{speed:12,lateral:0}).body.key,kind);
    props.update([{key:kind,speed:10,nx:0,nz:-1}]);
    assert.equal(props.obstacle(prop,{speed:0,lateral:0}),null);
  }
  assert.equal(captured.length,2);props.reset();assert.equal(props.count(),0);
});
test('ride-along can back up to a missed passenger stop',()=>{
  const s=400, stop=route.at(s,route.lane(s));stop.s=s;
  const car={...spawnCab(world,route,s+5),speed:0,yawRate:0};
  assert(tourInput(route,car,route.nearest(car.x,car.z),stop,12).throttle<0);
  assert.equal(tourInput(route,car,route.nearest(car.x,car.z),{...stop,kind:'light'},0).throttle,0);
});

test('a held arcade turn has more authority at city speed and respects unloaded front tires', () => {
  const controls = { throttle: 0, steer: 1 };
  const start = { speed: 18 };
  const standard = drive(1, controls, {}, start);
  const taxi = drive(1, controls, { arcadeCab: true }, start);
  assert(taxi.heading > standard.heading * 1.12);
  assert(taxi.heading < Math.PI/3, 'city-speed turn stays controllable');
  const atSpeed={ speed: 60*.44704 };
  const road=drive(1, controls, { arcadeCab: true }, atSpeed);
  assert(Math.abs(road.lateral/road.speed)<.07, 'ground velocity follows the turn at 60 mph');
  const slide=drive(.65, {steer:1,brake:1,throttle:0}, {arcadeCab:true,serviceBrake:false}, road);
  const recovered=drive(1, {steer:0,throttle:0}, {arcadeCab:true}, slide);
  assert(Math.abs(slide.lateral)>2 && Math.abs(recovered.lateral)<.35);
  assert(Math.abs(recovered.yawRate)<.06 && recovered.grip===1);
  const unloaded = drive(1, controls, { arcadeCab: true, capacity: [0, 0, 0, 0] }, start);
  assert.equal(unloaded.heading, 0);
});

test('the manual cab can whip in reverse and recover grip while the accelerator stays down',()=>{
  const tune={arcadeCab:true,quickReverse:true};
  const back=drive(1,{throttle:-1},tune);
  assert(back.speed < -8 && back.speed > -11);
  const whip=drive(.65,{throttle:-1,steer:1},tune,back);
  assert(whip.heading < -.5 && whip.heading > -1.1);
  const straight=drive(1.25,{throttle:-1},tune,whip);
  assert(Math.abs(straight.lateral)<.1 && Math.abs(straight.yawRate)<.02);
  const catchSlide=drive(1.25,{throttle:1},tune,{speed:12,lateral:5,yawRate:.3,grip:.3});
  assert(Math.abs(catchSlide.lateral)<.1 && Math.abs(catchSlide.yawRate)<.02 && catchSlide.grip===1);
});
