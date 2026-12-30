import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import { makeCar } from '../src/sim/car.ts';
import { stepReferenceDriving } from '../src/sim/reference-driving.ts';
import { QUICK_NOS, QUICK_ROAD } from './race/tune.mjs';
import { bindRaceStart, bindTouchDriving, thumbTravel, thumbWalk, touchDrivingInput } from './touch-driving.mjs';
import { withThumbHelp } from './sticky/thumb-help.mjs';

const dt = 1/60;
const grip = { arcadeCab:true, roadTyres:true, quick:QUICK_ROAD, serviceBrake:true, capacity:[2.28,2.28,2.28,2.28], halfTrack:.77, yawK2:1.6 };
const drive = (car, input, limits = grip) => ({...car, ...stepReferenceDriving(car, {...input,actions:0}, 1, 0, 0, 25, limits)});

test('only an accepted touch start engages race gas, after grid placement', () => {
  const button = new EventTarget(), calls = [];
  let accepted = true;
  bindRaceStart(button, () => { calls.push('grid'); return accepted; }, () => calls.push('gas'), { matches: true });
  const send = (type, pointerType, detail = 0) =>
    button.dispatchEvent(Object.assign(new Event(type), { pointerType, detail }));

  send('pointerdown', 'touch');
  assert.deepEqual(calls, []);
  send('click', 'touch', 1);
  assert.deepEqual(calls.splice(0), ['grid', 'gas']);
  // WebKit reports a mouse click after the touch pointer events.
  send('pointerdown', 'touch');
  send('pointerup', 'touch');
  send('click', 'mouse', 1);
  assert.deepEqual(calls.splice(0), ['grid', 'gas']);
  // Older click events lack pointerType.
  send('pointerdown', 'touch');
  send('click', undefined, 1);
  assert.deepEqual(calls.splice(0), ['grid', 'gas']);

  send('pointerdown', 'touch');
  send('pointercancel', 'touch');
  send('click', undefined, 1);
  send('pointerdown', 'touch');
  send('click', ''); // keyboard shortcut calls button.click()
  send('pointerdown', 'touch');
  send('pointerdown', 'mouse'); // a real mouse press replaces any stale finger
  send('click', 'mouse', 1);
  accepted = false;
  send('click', 'touch', 1);
  assert.deepEqual(calls, ['grid', 'grid', 'grid', 'grid']);
});

test('a touch on a fine-pointer device starts the countdown without gas while the sticks are hidden', () => {
  const button = new EventTarget(), touchScreen = { matches: false };
  let starts = 0, launches = 0;
  bindRaceStart(button, () => ++starts, () => ++launches, touchScreen);
  const tap = () => button.dispatchEvent(Object.assign(new Event('click'), { pointerType: 'touch', detail: 1 }));
  tap();
  assert.deepEqual([starts, launches], [1, 0]);
  // A convertible can switch its primary pointer after binding the button.
  touchScreen.matches = true;
  tap();
  assert.deepEqual([starts, launches], [2, 1]);
});

test('touch gas is quick (0 to 60 mph in about 2 s) and holds 70 mph, eases into corners, and Boost goes faster', () => {
  function simulate(steer, pedal, firing = false) {
    let car = makeCar(0,0,0), input = {steer:0,throttle:0};
    const down = new Set([pedal]);
    for (let tick=0; tick<12*60; tick++) {
      input = touchDrivingInput(input, steer, down, car.speed, dt, false, false, 0, firing);
      car = drive(car, input, firing ? {...grip,quick:QUICK_NOS[0]} : grip);
    }
    return car;
  }
  const straight=simulate(0,'w'), corner=simulate(1,'w'), fast=simulate(0,'shift',true), dry=simulate(0,'shift');
  assert.ok(straight.speed>28 && straight.speed<32);
  assert.ok(corner.speed>12 && corner.speed<15.5, corner.speed.toFixed(1));
  assert.ok(fast.speed>straight.speed*1.6);
  assert.equal(dry.speed, 0, 'Boost with an empty meter is no gas pedal');
  let car = makeCar(0,0,0), input = {steer:0,throttle:0}, t60 = 0;
  for (let tick=1; !t60 && tick<300; tick++) {
    input = touchDrivingInput(input, 0, new Set(['w']), car.speed, dt);
    car = drive(car, input);
    if (car.speed >= 26.8) t60 = tick*dt;
  }
  assert.ok(t60 > 1.5 && t60 < 2.3, t60.toFixed(2) + ' s');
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
  // (2026-12-25: brake and steer together turn the car in, so it turns twice as far here; the slide is held as an angle, under 6.5 degrees)
  assert.ok(braking.grip===1 && braking.heading>.9 && Math.abs(braking.lateral/braking.speed)<.11, JSON.stringify(braking));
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
    style = { setProperty() {} };
    setPointerCapture(id) { this.captured=id; }
    setAttribute() {}
    getBoundingClientRect() { return {width:145,height:145}; }
  }
  const pad=new Control(), slider=new Control(), gas=new Control(), brake=new Control();
  slider.parentElement=pad; gas.dataset.key='w'; brake.dataset.key='brake';
  const driveSlider = new Control(); driveSlider.parentElement = new Control();
  const controls=bindTouchDriving(slider,driveSlider,[gas,brake],()=>{});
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

test('the touch Horn and Drift buttons: held keys the game reads, Drift brakes like Space, and race gas is automatic', () => {
  class Control extends EventTarget {
    dataset = {};
    style = { setProperty() {} };
    setPointerCapture(id) { this.captured=id; }
    setAttribute() {}
    getBoundingClientRect() { return {width:145,height:145}; }
  }
  const pad=new Control(), slider=new Control(), horn=new Control(), drift=new Control();
  slider.parentElement=pad; horn.dataset.key='horn'; drift.dataset.key='drift';
  let engaged=0;
  const driveSlider = new Control(); driveSlider.parentElement = new Control();
  const controls=bindTouchDriving(slider,driveSlider,[horn,drift],()=>{engaged++;});
  const pointer=(control,type,id)=>control.dispatchEvent(Object.assign(new Event(type,{cancelable:true}),{pointerId:id,pointerType:'touch',clientX:0}));
  pointer(horn,'pointerdown',7);
  assert.ok(controls.has('horn') && controls.active && engaged===1, 'a held Horn reads as the horn and engages touch driving');
  pointer(horn,'pointerup',7);
  assert.ok(!controls.has('horn'));
  pointer(drift,'pointerdown',8);
  const held=controls.sample(18,dt);
  assert.ok(controls.has('drift') && held.handbrake===true && held.brake===1 && held.throttle===0, 'Drift is the hand brake (Space today)');
  pointer(drift,'pointercancel',8);
  assert.equal(controls.sample(18,dt).handbrake,false);
  // Race key map: touch gas is automatic, Boost has no kickdown, and the corner auto-brake is off.
  let input={steer:0,throttle:0};
  for(let i=0;i<30;i++) input=touchDrivingInput(input,1,new Set(),20,dt,true);
  assert.ok(input.throttle>.99 && input.brake===0 && input.kickdown===false);
  const shift=touchDrivingInput(input,0,new Set(['shift']),20,dt,true);
  assert.ok(shift.kickdown===false && shift.throttle>.99);
  const city=touchDrivingInput({steer:1,throttle:0},1,new Set(['w']),20,dt);
  assert.ok(city.brake>0 && city.throttle===0, 'outside a race the corner auto-brake is as before');
});

test('Boost on the street gives full gas while its burst runs, also with the help for one thumb on top (issue 476)', () => {
  class Control extends EventTarget {
    dataset = {};
    style = { setProperty() {} };
    setPointerCapture() {}
    setAttribute() {}
    getBoundingClientRect() { return {width:145,height:145}; }
  }
  const slider=new Control(), pedal=new Control(), boost=new Control();
  slider.parentElement=new Control(); pedal.parentElement=new Control(); boost.dataset.key='shift';
  // (the page puts the help on the same object that the game asks: sticky/index.js)
  const controls=bindTouchDriving(slider,pedal,[boost],()=>{});
  withThumbHelp(controls,()=>({heading:0,road:{heading:0,d:0,lane:0}}));
  const press=(type)=>boost.dispatchEvent(Object.assign(new Event(type,{cancelable:true}),{pointerId:3,pointerType:'touch',clientX:0}));
  const drive=(ticks,firing)=>{ let input; for(let i=0;i<ticks;i++) input=controls.sample(45,dt,false,false,firing); return input; };
  press('pointerdown');
  assert.ok(drive(1,false).boost,'the press reaches the bottles');
  assert.equal(drive(20,true).throttle,1,'the thumb is on Boost, not on the gas: the burst gives the gas');
  press('pointerup');
  assert.equal(drive(20,true).throttle,1,'one press is one whole burst');
  assert.equal(drive(20,false).throttle,0,'no gas after it');
});

test('the touch panel has Horn and Drift buttons beside Boost', () => {
  const html=fs.readFileSync(new URL('./index.html',import.meta.url),'utf8');
  const panel=html.slice(html.indexOf('<div id="touch">'),html.indexOf('</div>',html.indexOf('<div id="touch">')));
  assert.match(panel,/<button data-key="horn"[^>]*>Horn<\/button>/);
  assert.match(panel,/<button data-key="drift"[^>]*>Drift<\/button>/);
});

test('M3, while the race tune drives: Drift is the drift button (no brake, the gas stays on) and Boost presses the meter', () => {
  let input={steer:0,throttle:0};
  for(let i=0;i<30;i++) input=touchDrivingInput(input,1,new Set(['drift']),20,dt,true,true);
  assert.ok(input.drift===true && input.handbrake===false && input.brake===0 && input.throttle>.99, 'Drift held: no brake, full gas');
  const boost=touchDrivingInput(input,0,new Set(['shift']),20,dt,true,true);
  assert.ok(boost.boost===true && boost.kickdown===false && boost.throttle>.99);
  const braking=touchDrivingInput(input,0,new Set(['brake']),20,dt,true,true);
  assert.ok(braking.brake===1 && braking.throttle===0 && braking.drift===false);
  // Outside the race tune the Drift button is still the hand brake.
  const city=touchDrivingInput({steer:0,throttle:0},1,new Set(['drift']),18,dt);
  assert.ok(city.handbrake===true && city.brake===1 && city.drift===undefined);
});

test('right thumb travel meters the gas, brakes to a stop and then reverses without a second gesture', () => {
  const neutral = { steer: 0, throttle: 0 };
  const sample = (pedal, speed) => touchDrivingInput(neutral, 0, new Set(), speed, 1, false, false, pedal);
  assert.ok(sample(.5, 2).throttle > 0);
  assert.equal(sample(.5, 2).throttle, sample(1, 2).throttle / 2);
  assert.equal(sample(-.4, 3).brake, .4);
  assert.equal(sample(-.4, 3).throttle, 0);
  assert.ok(sample(-.4, 0).throttle < 0);
  assert.equal(sample(-.4, 0).brake, 0);
  assert.equal(sample(0, -2).throttle, 0);
});

test('cancelling either thumb neutralizes only that axis', () => {
  class Pad extends EventTarget {
    style = { setProperty() {} };
    setPointerCapture() {}
    setAttribute() {}
    getBoundingClientRect() { return { width: 100, height: 100 }; }
  }
  const steering = new Pad(), pedal = new Pad();
  steering.parentElement = new Pad();
  pedal.parentElement = new Pad();
  const controls = bindTouchDriving(steering, pedal, [], () => {});
  const send = (pad, type, id, x = 50, y = 50) => pad.parentElement.dispatchEvent(
    Object.assign(new Event(type, {cancelable:true}), {pointerId:id, pointerType:'touch', clientX:x, clientY:y}));
  for (const [cancel, other] of [[steering, pedal], [pedal, steering]]) {
    controls.clear();
    send(steering, 'pointerdown', 11); send(pedal, 'pointerdown', 13);
    send(steering, 'pointermove', 11, 90); send(pedal, 'pointermove', 13, 50, 10);
    assert.equal(controls.sample(2, 1).steer, 1);
    send(cancel, 'pointercancel', cancel === pedal ? 13 : 11);
    const result = controls.sample(2, 1);
    assert.equal(cancel.value, '0');
    assert.equal(other.value, '100');
    assert.equal(result.steer > 0, other === steering);
    assert.equal(result.throttle > 0, other === pedal);
  }
});

test('on foot a thumb that goes up walks straight on, and one that goes to the side turns', () => {
  assert.deepEqual(thumbWalk(0, 0), { steer: 0, throttle: 0 });
  // (no thumb goes straight up: a small lean is no turn)
  for (const lean of [-.2, -.1, .1, .2]) assert.ok(thumbWalk(lean, 1).steer === 0 && thumbWalk(lean, 1).throttle === 1, String(lean));
  assert.ok(thumbWalk(.7, 1).steer > .4 && thumbWalk(-.7, 1).steer < -.4, 'a corner push walks and turns');
  assert.ok(thumbWalk(.5, 0).steer < .4, 'half a push turns slowly');
  assert.deepEqual(thumbWalk(1, 0), { steer: 1, throttle: 0 });
  assert.deepEqual(thumbWalk(-1, 1), { steer: -1, throttle: 1 });
  assert.equal(thumbWalk(0, -1).throttle, -1);
  for (let across = -1, last = -Infinity; across <= 1; across += .05) {
    const { steer } = thumbWalk(across, .8);
    assert.ok(steer >= last && Math.abs(steer) <= 1, 'the turn grows with the thumb');
    last = steer;
  }
});

test('on foot the left stick walks and Run runs; in the car the same thumb only steers', () => {
  class Pad extends EventTarget {
    dataset = {};
    look = {};
    style = { setProperty: (name, value) => { this.look[name] = value; } };
    setPointerCapture() {}
    setAttribute() {}
    getBoundingClientRect() { return { width: 100, height: 100 }; }
  }
  const steering = new Pad(), pedal = new Pad(), run = new Pad();
  steering.parentElement = new Pad();
  pedal.parentElement = new Pad();
  run.dataset.key = 'shift';
  const controls = bindTouchDriving(steering, pedal, [run], () => {});
  const send = (pad, type, id, x = 50, y = 50) => pad.dispatchEvent(
    Object.assign(new Event(type, { cancelable: true }), { pointerId: id, pointerType: 'touch', clientX: x, clientY: y }));
  const thumb = steering.parentElement;
  send(thumb, 'pointerdown', 1);
  assert.deepEqual(controls.walkInput(), { steer: 0, throttle: 0, brake: 0, actions: 0 }, 'a thumb that rests does nothing');
  send(thumb, 'pointermove', 1, 54, 5);
  assert.deepEqual(controls.walkInput(), { steer: 0, throttle: 1, brake: 0, actions: 0 }, 'up walks');
  assert.equal(thumb.look['--stick-rise'], '-74%', 'the knob goes up with the thumb');
  assert.ok(controls.sample(8, .2).throttle === 0 && controls.sample(8, .2).brake === 0, 'in the car a thumb that slides up gives no gas');
  send(run, 'pointerdown', 2);
  assert.deepEqual(controls.walkInput(), { steer: 0, throttle: 1, brake: 1, actions: 0 }, 'with Run held it runs');
  send(thumb, 'pointermove', 1, 50, 95);
  assert.equal(controls.walkInput().throttle, -1, 'down steps back, with Run too');
  send(thumb, 'pointerup', 1);
  assert.equal(thumb.look['--stick-rise'], '0%');
  assert.deepEqual(controls.walkInput(), { steer: 0, throttle: 1, brake: 1, actions: 0 }, 'Run on its own runs on');
  send(run, 'pointerup', 2);
  assert.ok(!controls.active && controls.walkInput().throttle === 0, 'nothing held: the player stands');
});
