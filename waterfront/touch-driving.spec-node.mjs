import assert from 'node:assert/strict';
import test from 'node:test';
import { makeCar } from '../src/sim/car.ts';
import { stepReferenceDriving } from '../src/sim/reference-driving.ts';
import { bindTouchDriving, thumbTravel, touchDrivingInput } from './touch-driving.mjs';

const dt = 1/60;
const grip = { arcadeCab:true, serviceBrake:true, capacity:[2.28,2.28,2.28,2.28], halfTrack:.77, yawK2:1.6 };
const drive = (car, input, limits = grip) => ({...car, ...stepReferenceDriving(car, {...input,actions:0}, 1, 0, 0, 25, limits)});

test('touch gas cruises at city speed, eases into corners, and reserves high acceleration for Boost', () => {
  function simulate(steer, pedal) {
    let car = makeCar(0,0,0), input = {steer:0,throttle:0};
    const down = new Set([pedal]);
    for (let tick=0; tick<12*60; tick++) {
      input = touchDrivingInput(input, steer, down, car.speed, dt);
      car = drive(car, input, {...grip,kickdown:input.kickdown});
    }
    return car;
  }
  const straight=simulate(0,'w'), corner=simulate(1,'w'), fast=simulate(0,'shift');
  assert.ok(straight.speed>14 && straight.speed<16.5);
  assert.ok(corner.speed>8 && corner.speed<10);
  assert.ok(fast.speed>straight.speed*2);
  assert.ok(Math.abs(corner.lateral/corner.speed)<.09);
});

test('steering gives a small correction near centre, reaches either lock, and unwinds across slower display frames', () => {
  assert.equal(thumbTravel(2.8,140),0);
  assert.equal(thumbTravel(-70,140),-1);
  assert.equal(thumbTravel(70,140),1);
  const input = {steer:0, throttle:0};
  const nudge = touchDrivingInput(input, thumbTravel(9,140), new Set(), 14, .1);
  assert.ok(nudge.steer>0 && nudge.steer<.1);
  const atRate = rate => {
    let previous = input;
    for(let i=0;i<rate*.2;i++) previous=touchDrivingInput(previous,1,new Set(),14,1/rate);
    assert.equal(previous.steer,1);
    for(let i=0;i<rate*.1;i++) previous=touchDrivingInput(previous,0,new Set(),14,1/rate);
    return previous.steer;
  };
  for(const rate of [20,60,120]) assert.ok(atRate(rate)<1e-10);
});

test('the service brake retains steering and grip, and a released parking brake regains traction during a wet turn', () => {
  function scenario(initial, ticks, steer, throttle, brake, serviceBrake) {
    let car = initial;
    for(let i=0;i<ticks;i++) car=drive(car,{steer,throttle,brake},{...grip,serviceBrake});
    return car;
  }
  const start={...makeCar(0,0,0),speed:20};
  const braking=scenario(start,30,1,0,1,true);
  assert.ok(braking.grip===1 && braking.heading>.09 && Math.abs(braking.lateral)<.7);
  const sliding=scenario(start,30,1,0,1,false);
  assert.ok(sliding.grip===0 && Math.abs(sliding.lateral)>3);
  const recovered=scenario(sliding,60,.72,.56,0,true);
  assert.ok(recovered.grip===1 && Math.abs(recovered.lateral/recovered.speed)<.055);
  const straight=scenario(recovered,45,0,0,0,true);
  assert.ok(Math.abs(straight.lateral)<.09 && Math.abs(straight.yawRate)<.025);
});

test('simultaneous pedal and steering touches own their captures independently and recover on cancellation', () => {
  class Control extends EventTarget {
    dataset = {};
    setPointerCapture(id) { this.captured=id; }
    setAttribute() {}
    getBoundingClientRect() { return {width:145}; }
  }
  const pad=new Control(), slider=new Control(), gas=new Control(), brake=new Control();
  slider.parentElement=pad; gas.dataset.key='w'; brake.dataset.key='brake';
  const controls=bindTouchDriving(slider,[gas,brake],()=>{});
  const pointer=(control,type,id,x=0)=>control.dispatchEvent(Object.assign(new Event(type,{cancelable:true}),{pointerId:id,pointerType:'touch',clientX:x}));
  pointer(gas,'pointerdown',3); pointer(gas,'pointerdown',4);
  pointer(pad,'pointerdown',1,80); pointer(pad,'pointerdown',2,132);
  pointer(pad,'pointermove',2,140);
  assert.equal(controls.sample(8,.2).steer,0);
  pointer(pad,'pointermove',1,147);
  pointer(gas,'pointercancel',3);
  let result=controls.sample(8,.2);
  assert.ok(result.steer===1 && result.throttle>0);
  pointer(brake,'pointerdown',6);
  result=controls.sample(9,dt);
  assert.ok(result.brake===1 && result.throttle===0);
  pointer(brake,'lostpointercapture',6);
  pointer(pad,'pointercancel',1);
  pointer(gas,'pointerup',4);
  result=controls.sample(8,.2);
  assert.ok(!controls.active && result.throttle===0 && result.steer===0 && result.brake===0);
  pointer(gas,'pointerdown',1); controls.clear();
  assert.equal(controls.sample(0,dt).throttle,0);
});
