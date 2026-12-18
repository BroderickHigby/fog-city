import test from 'node:test';
import assert from 'node:assert/strict';
import {createFootsteps} from './footsteps.mjs';

const car={x:0,z:0,speed:0},viewer={fx:0,fz:-1};
function listen(people,guests=[],cab=car,head=viewer,inside=false){
  const sound=createFootsteps(),notes=[];
  for(let tick=0;tick<75;tick++)sound.update(cab,head,people,guests,tick/60,1/60,inside,(id,gain,rate,cutoff,pan)=>notes.push({id,gain,rate,cutoff,pan,tick}));
  return notes;
}
test('only nearby moving feet make sounds, and the four nearest sources have distinct timing',()=>{
  const people=Array.from({length:9},(_,i)=>({id:i,x:i+1,z:0,v:1.3}));
  const notes=listen(people);
  assert.ok(notes.length>=6&&notes.length<=13);
  assert.ok(new Set(notes.slice(0,4).map(n=>n.tick)).size>=3);
  assert.ok(notes.every(n=>n.pan>.9));
  assert.deepEqual(listen([{...people[0],v:0},{...people[0],x:15},{...people[0],visible:false}]),[]);
});
test('turning the camera reverses stereo direction; the cab interior muffles the steps',()=>{
  const person={id:42,x:-3,z:0,v:1.3};
  const outside=listen([],[person]),inside=listen([],[person],car,{fx:0,fz:1},true);
  assert.ok(outside.length>1);
  assert.equal(outside.length,inside.length);
  assert.ok(outside[0].pan<-.9&&inside[0].pan>.9);
  assert.ok(inside[0].gain<outside[0].gain&&inside[0].cutoff<outside[0].cutoff);
});
