import test from 'node:test';
import assert from 'node:assert/strict';
import { createPassengerDoor, curbsideDoorPoint, boardingPath } from './passenger-door.mjs';

import {BOARD, ALIGHT} from './boarding/script.mjs';
import {DOOR_IN, DOOR_OUT} from './boarding/door-times.mjs';

test('the rider opens and closes the rear door once per stop, after reaching its handle', () => {
  const door=createPassengerDoor();
  for(const [state,script,mode] of [['boarding',BOARD],['exiting',ALIGHT],['boarding',{duration:DOOR_IN.duration,events:DOOR_IN},'door-in'],['exiting',{duration:DOOR_OUT.duration,events:DOOR_OUT},'door-out']]){
    door.step({state:'approaching',t:null});
    assert.equal(door.fraction,0);
    const events=[];
    let peak=0;
    for(let i=0;i<=Math.ceil(script.duration*60);i++){
      const t=i/60, event=door.step({state,t,entryMode:mode,exitMode:mode});
      if(t<script.events.latch)assert.equal(door.fraction,0);
      peak=Math.max(peak,door.fraction);
      if(event)events.push(event);
    }
    assert(peak>=1 && peak<1.06);
    assert.equal(door.fraction,0);
    assert.deepEqual(events,['unlatch','shut']);
  }
  const rotated=curbsideDoorPoint({x:10,z:20,heading:Math.PI/2},[1.2,0,.95]);
  assert(Math.abs(rotated.x-9.05)<1e-8 && Math.abs(rotated.z-21.2)<1e-8);
});

test('a rider can walk around either end of an angled or reversed taxi to the passenger side',()=>{
  for(const heading of [0,.7,Math.PI]){
    const car={x:0,z:0,heading}, door=curbsideDoorPoint(car);
    const path=boardingPath(car,{x:-2.6,z:.1});
    assert(path.length>=1);
    assert(Math.hypot(path.at(-1).x-door.x,path.at(-1).z-door.z)<1e-8);
    let start={x:-2.6,z:.1};
    for(const end of path){
      for(let t=0;t<=1;t+=.02){
        const dx=start.x+(end.x-start.x)*t, dz=start.z+(end.z-start.z)*t;
        const localX=dx*Math.cos(heading)+dz*Math.sin(heading), localZ=-dx*Math.sin(heading)+dz*Math.cos(heading);
        assert(Math.abs(localX)>.98||Math.abs(localZ)>2.25);
      }
      start=end;
    }
  }
});
