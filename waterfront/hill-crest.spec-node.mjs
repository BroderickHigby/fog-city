import assert from 'node:assert/strict';
import test from 'node:test';
import {makeCar, sampleGround} from '../src/sim/car.ts';
import {buildWorld} from '../src/sim/world.ts';
import {advanceCab, DT} from './journey.mjs';
import {tireContactLimits} from './landscape/driving-surface.mjs';
import {restingSuspension, stepCurb} from './suspension.mjs';

const world=buildWorld([]);
const surface = (base, x, z) => ({...base, h:Math.max(0, 6 - .22*Math.max(0,-z)), slopeF:z <= 0 && z > -6/.22 ? -.22 : 0, slopeR:0});
function drive(speed) {
  let car={...makeCar(0,2,0,6),speed}, airborne=0, clearance=0, landed=false;
  for(let i=0;i<3/DT;i++) {
    const contact=tireContactLimits(car,restingSuspension(),Array(4).fill('pavement'),0);
    car=advanceCab(world,car,{throttle:0,steer:0,brake:0,actions:0},[],[],1,undefined,contact,surface);
    clearance=Math.max(clearance,car.y-surface({},car.x,car.z).h);
    if(!car.grounded) airborne++;
    if(airborne && car.grounded) landed=true;
  }
  return {airborne,clearance,landed};
}
test('neighborhood-speed wheels track the grade and a fast downhill crest releases and lands', () => {
  const slow=drive(11), fast=drive(27);
  assert.equal(slow.airborne,0);
  assert.ok(fast.clearance>.3 && fast.airborne>3 && fast.landed,JSON.stringify(fast));
});

test('all four tires unload over a fast rounded bump and settle after landing', () => {
  // The same terrain sampling, wheelbase and suspension updates run in the game.
  const nx=17, nz=257, cellSizeM=.25, z0=-50;
  const heights=Array.from({length:nx*nz}, (_,i) => {
    const distance=-(z0 + Math.floor(i/nx)*cellSizeM);
    return distance>0 && distance<8 ? .26*(1-Math.cos(Math.PI*distance/4)) : 0;
  });
  const road=buildWorld([{tileId:'rounded-bump', buildings:[],
    ground:{x0:-2,z0,nx,nz,cellSizeM,heights}}]);
  function cross(speed) {
    let car={...makeCar(0,2,0,0),speed}, suspension=restingSuspension();
    let clearance=0, airborneTicks=0, landings=0;
    for (let i=0;i<180;i++) {
      const before=car;
      const contact=tireContactLimits(car,suspension,Array(4).fill('pavement'),0);
      const coast={throttle:0,steer:0,brake:0,actions:0};
      const next=advanceCab(road,car,coast,[],[],Math.min(1,suspension.traction),undefined,contact);
      ({car,suspension}=stepCurb(next,suspension,()=>0,DT,before));
      clearance=Math.max(clearance,car.y-sampleGround(road,car.x,car.z,car.heading).h);
      if (!car.grounded) {
        airborneTicks++;
        assert.equal(suspension.groundedWheels,0);
      }
      if (car.grounded && !before.grounded) landings++;
    }
    return {airborneTicks,clearance,landings,grounded:car.grounded,wheels:suspension.groundedWheels};
  }
  const slow=cross(4), fast=cross(15.65);
  assert.equal(slow.airborneTicks,0);
  assert.ok(fast.airborneTicks*DT>.2 && fast.airborneTicks*DT<.8,JSON.stringify(fast));
  assert.ok(fast.clearance>.2 && fast.clearance<.8,JSON.stringify(fast));
  assert.equal(fast.landings,1);
  assert.ok(fast.grounded && fast.wheels===4);
});
