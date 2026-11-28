import test from 'node:test';
import assert from 'node:assert/strict';
import {makeCar} from '../src/sim/car.ts';
import {restingSuspension,stepCurb} from './suspension.mjs';

const dt=1/60, flat=()=>0;
function sustainedLoad(drive,corner) {
  let s=restingSuspension(), previous={...makeCar(0,0,0),speed:25};
  for (let i=0;i<60;i++) {
    const car={...previous,speed:previous.speed+drive*dt,heading:previous.heading+corner*dt/previous.speed};
    ({suspension:s}=stepCurb(car,s,flat,dt,previous));
    previous=car;
  }
  return s;
}
test('braking transfers weight onto the front tires through chassis pitch',()=>{
 const s=sustainedLoad(-6,0),[fl,fr,rl,rr]=s.normalLoad;
 assert(s.pitch<-.01 && Math.abs(s.roll)<1e-5);
 assert(fl>1.1&&fr>1.1&&rl<.9&&rr<.9);
 assert(Math.abs(fl+fr+rl+rr-4)<.03);
});
test('in a steady right turn the left tires support more load, even at constant forward speed',()=>{
 const s=sustainedLoad(0,6),[fl,fr,rl,rr]=s.normalLoad;
 assert(s.roll>.02 && Math.abs(s.pitch)<.002);
 assert(fl>fr+.25&&rl>rr+.25);
 assert(Math.abs(fl+fr+rl+rr-4)<.03);
});
