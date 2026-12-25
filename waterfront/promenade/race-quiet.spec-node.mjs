// The extra people of the busy sidewalks wait for the first part of a race, and nobody comes or goes in view.
import assert from 'node:assert/strict';
import test from 'node:test';
import { FANS_M, QUIET_M, UNSEEN_M, raceQuiet } from './race-quiet.mjs';

const street=()=>{
  const people=Array.from({length:200},(_,id)=>({id,x:id*10,z:3,leader:-1,mate:-1,busy:id%2===0,onFare:false}));
  people[41].busy=people[40].busy=true;people[41].leader=40;people[40].mate=41;
  return {tick:0,busy:true,closed:false,people,close:{}};
};
const drive=(state,car,to,step=.75)=>{
  const seen=[];
  while(Math.abs(car.x-to)>step){
    const before=state.people.map(w=>w.x);
    car.x+=Math.sign(to-car.x)*step;raceQuiet(state,car);state.tick++;
    state.people.forEach((w,i)=>{if(w.x!==before[i])seen.push(Math.min(Math.abs(before[i]-car.x),Math.abs(w.x-car.x)));});
  }
  return seen;
};
const count=(state,car)=>state.people.filter(w=>w.busy&&Math.abs(w.x-car.x)<UNSEEN_M).length;

test('put on the grid: the extra people near it wait, the others stay',()=>{
  const state=street(),car={x:1900,z:0};
  raceQuiet(state,car);state.tick++;
  const all=count(state,{x:300});
  assert(all>15);
  state.closed=true;raceQuiet(state,car);state.tick++;
  car.x=300;raceQuiet(state,car);state.tick++;
  assert.equal(count(state,car),0);
  assert.equal(state.people.filter(w=>!w.busy&&w.x<1e5).length,state.people.filter(w=>!w.busy).length);
});

test('a grid 25 m from the car counts as well, and a short rejoin late in the race does not start the wait again',()=>{
  const state=street(),car={x:300,z:0};
  raceQuiet(state,car);state.tick++;
  state.closed=true;raceQuiet(state,car);state.tick++;
  car.x+=25;raceQuiet(state,car);state.tick++;
  assert.equal(count(state,car),0);
  drive(state,car,1200);const now=count(state,car);assert(now>10);
  car.x+=20;raceQuiet(state,car);state.tick++;
  assert(count(state,car)>10);
});

test('a race that starts where the car stands takes nobody away in view, and the streets fill again out of view',()=>{
  const state=street(),car={x:100,z:0};
  raceQuiet(state,car);state.tick++;
  const here=count(state,car);
  state.closed=true;raceQuiet(state,car);state.tick++;
  assert.equal(count(state,car),here,'who stands in view stays');
  const early=drive(state,car,100+QUIET_M*.8);
  assert.equal(count(state,{x:car.x+30}),0,'the road ahead is quiet');
  const late=drive(state,car,1400);
  assert(count(state,car)>15,'busy again');
  assert([...early,...late].every(d=>d>=UNSEEN_M-10),'nobody comes or goes in view');
});

test('after the race everybody is back on their own spot, and pairs stay together',()=>{
  const state=street(),car={x:400,z:0};
  raceQuiet(state,car);state.tick++;
  state.closed=true;raceQuiet(state,car);state.tick++;
  car.x=1500;raceQuiet(state,car);state.tick++;
  state.closed=false;
  const apart=()=>Math.abs(state.people[40].x-state.people[41].x);
  for(const to of [900,100,1900]){drive(state,car,to);assert(apart()<11);}
  drive(state,car,2600);
  for(const w of state.people)assert.deepEqual([w.x,w.z],[w.id*10,3]);
});

test('with the old number of people, and with no race, nothing changes',()=>{
  const state=street(),car={x:300,z:0},before=JSON.stringify(state.people);
  drive(state,car,900);assert.equal(JSON.stringify(state.people),before);
  const old={...street(),busy:false,closed:true};raceQuiet(old,car);assert.equal(old.quiet,undefined);
});

test('where fans line the curb, nobody else walks between them at the grid: one cast of bodies, so a walker beside a fan may be the same person twice',()=>{
  const state={...street(),fans:true},car={x:1900,z:0};
  raceQuiet(state,car);state.tick++;
  state.closed=true;raceQuiet(state,car);state.tick++;
  car.x=400;raceQuiet(state,car);state.tick++;
  assert.equal(state.people.filter(w=>Math.abs(w.x-car.x)<FANS_M).length,0);
  const beyond=state.people.filter(w=>!w.busy&&Math.abs(w.id*10-400)>FANS_M);
  assert(beyond.length>70&&beyond.every(w=>w.x===w.id*10),'the others stay');
  const seen=drive(state,car,1700);
  assert(seen.every(d=>d>=UNSEEN_M-10),'nobody comes or goes in view');
  for(const w of state.people)if(!w.busy)assert.equal(w.x,w.id*10,'back again');
});
