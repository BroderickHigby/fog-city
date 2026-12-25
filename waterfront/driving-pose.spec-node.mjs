import test from 'node:test';
import assert from 'node:assert/strict';
import { createBodyFilter, drivingPose } from './driving-pose.mjs';

const springs = { offset:0, pitch:0, roll:0, wheels:[0,0,0,0] };
const start = { x:0,y:0,z:0,pitch:0,roll:0,lateral:0,steer:0,speed:22.35,heading:0 };
test('the 50 mph cab moves on every display frame at 60, 120 and 144 Hz', () => {
  for (const hz of [60,120,144]) {
    const dt=1/60, frame=1/hz;
    let a=start, b={...start,z:-start.speed*dt}, carry=0, last=0;
    for(let i=0;i<hz*2;i++){
      carry+=frame;
      while(carry+1e-12>=dt){a=b;b={...b,z:b.z-b.speed*dt};carry-=dt;}
      const {car}=drivingPose(a,b,springs,springs,carry/dt);
      assert(Math.abs(last-car.z-start.speed*frame)<1e-9);
      last=car.z;
    }
  }
});
test('heading crosses north continuously and a curb lifts each tire independently',()=>{
  const pose=drivingPose({...start,heading:Math.PI-.02},{...start,heading:-Math.PI+.02},springs,
    {...springs,offset:.08,roll:.03,wheels:[0,.16,0,0]},.5);
  assert(Math.abs(pose.car.heading-Math.PI)<1e-10);
  assert.deepEqual(pose.suspension.wheels,[0,.08,0,0]);
  assert.equal(pose.suspension.offset,.04);
  assert.deepEqual(springs.wheels,[0,0,0,0]);
});
// The robots of 2026-12-25: a car put down in the Ferry Building and pushed out of it stood on another height twice in a moment. The
// body's spring threw it to and fro, further each time, until its height was no number: the camera had none either, and the game stopped.
test('the drawn body stays on its wheels at one step of the road after the other, up or down, at any frame rate',()=>{
  let seed=7;const rnd=()=>((seed=(seed*1103515245+12345)&0x7fffffff)/0x7fffffff);
  for(let n=0;n<1500;n++){
    const filter=createBodyFilter();
    let y=0;
    for(let i=0;i<24;i++){
      const dt=[1/120,1/60,1/30,.05,.1][Math.floor(rnd()*5)];
      if(rnd()<.4)y+=(rnd()*2-1)*1.49;
      const drawn=filter.apply({...start,y,speed:0,grounded:rnd()<.8},{...springs,wheels:[0,0,0,0].map(()=>(rnd()-.5)*.2)},dt);
      assert(Math.abs(drawn.offset)<.25&&Math.abs(drawn.pitch)<.25&&Math.abs(drawn.roll)<.25,`run ${n}, step ${i}: ${JSON.stringify(drawn)}`);
    }
  }
});
