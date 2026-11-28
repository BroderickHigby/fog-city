import test from 'node:test';
import assert from 'node:assert/strict';
import {cabAudio,cabBody} from './cab-audio.mjs';

test('cab upshifts lower rpm and the engine is still audible at the speed cap',()=>{
 const dt=1/60;let a,shift=0,atFirstShift;
 for(let i=0;i<540;i++){
  const prev=a;a=cabAudio(a,Math.min(29,i/12),1,dt);
  if(a.gear>(prev?.gear??0)){shift++;if(shift===1)atFirstShift=prev.rpm;}
  if(i===145)assert(a.rpm<atFirstShift);
 }
 assert.equal(shift,3);
 assert(a.params.engineGain>.05&&a.params.load>.60);
 const coast=cabAudio(a,29,0,1);
 assert(coast.params.engineGain<a.params.engineGain&&coast.params.engineGain>.04);
 assert(coast.params.load<a.params.load);
});

test('engine body stays steady while the pedal is held at the cap, then recedes on lift',()=>{
 const dt=1/60;let s;
 for(let i=0;i<900;i++)s=cabAudio(s,Math.min(29,i/12),1,dt);
 const start=cabBody(s);
 for(let i=0;i<180;i++)s=cabAudio(s,29,1,dt);
 const atCap=cabBody(s);
 assert(atCap.strength>.012&&atCap.strength<.018);
 assert(Math.abs(start.strength-atCap.strength)<.0001);
 assert(atCap.fundamentalHz>32&&atCap.fundamentalHz<40);
 assert.equal(atCap.harmonicHz,2*atCap.fundamentalHz);
 const lifted=cabBody(cabAudio(s,29,0,1));
 assert(lifted.harmonic<atCap.harmonic*.35&&lifted.strength>0);
});

test('rolling noise follows the surface and falls silent when the wheels are unloaded', () => {
  const road = (wetness,soft,load) => cabAudio(undefined,17,0,1/60,{wetness,soft,load}).params;
  const dry=road(0,0,1), wet=road(1,0,1), turf=road(1,1,1);
  assert(wet.roarCutoff>dry.roarCutoff && wet.roarGain>dry.roarGain);
  assert(turf.roarCutoff<dry.roarCutoff && turf.roarGain>0);
  assert.equal(road(1,0,0).roarGain,0);
  assert.equal(road(0,0,.5).roarGain,dry.roarGain/2);
});

test('the automatic idles low, holds a gear under load and settles into a lower note on lift', () => {
  const dt = 1/60;
  function hold(state, speed, pedal, seconds) {
    for (let i=0; i<seconds/dt; i++) state=cabAudio(state,speed,pedal,dt);
    return state;
  }
  const idle=hold(undefined,0,0,2);
  assert(idle.rpm>=650 && idle.rpm<=750);
  const cruise=hold(idle,17.5,.03,3);
  assert.equal(cruise.gear,3);
  assert(cruise.rpm>1200 && cruise.rpm<1500);
  const pass=hold(cruise,17.5,1,1);
  assert.equal(pass.gear,2);
  assert(pass.rpm>cruise.rpm+520);
  assert(pass.params.load>cruise.params.load+.60);
  const coast=hold(pass,15,0,.8);
  assert(coast.rpm<pass.rpm-240 && coast.overrun>.3);
  assert(coast.params.engineGain<pass.params.engineGain);
  const reverse=hold(cruise,-2,-.35,1);
  assert.equal(reverse.gear,0);
  assert(reverse.rpm<1100 && reverse.cut===0);
});
