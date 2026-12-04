import test from 'node:test';
import assert from 'node:assert/strict';
import { drivingControlHeld, parkedWorkWindow } from './parked-work.js';
import { createStartQueue, GAP_FRAMES } from './start-queue.js';

test('held keyboard, a touch stick or gamepad prevents parked work; neutral input permits it', () => {
  const quiet = { active: false }, noKeys = new Set();
  for (const key of ['w','d','s','arrowdown',' ']) assert.equal(drivingControlHeld(new Set([key]), quiet, null), true);
  assert.equal(drivingControlHeld(noKeys, {active:true}, null), true);
  assert.equal(drivingControlHeld(noKeys, quiet, {axes:[-.5]}), true);
  assert.equal(drivingControlHeld(noKeys, quiet, {buttons:Array.from({length:8},(_,i)=>({value:i===7?.6:0}))}), true);
  assert.equal(drivingControlHeld(noKeys, quiet, {axes:[.01]}), false);
  let ms = 0;
  const allowed = parkedWorkWindow({now:()=>ms,quietMs:650});
  assert.equal(allowed(false),false);
  ms=2000; assert.equal(allowed(true,true),false);
  ms=4000; assert.equal(allowed(true),false);
  ms=4300; assert.equal(allowed(true,true),false);
  ms=5000; assert.equal(allowed(true),false);
  ms=5650; assert.equal(allowed(true),true);
  assert.equal(allowed(false),false);
});

test('distant job is kept when gas goes down after dispatch and resumes after parking',async()=>{
  let allowed=true, built=0;
  const q=createStartQueue({at:{x:0,z:0}});
  q.later('harbor',[4000,0],()=>++built);
  q.started();
  const advance=()=>{for(let i=0;i<=GAP_FRAMES;i++)q.pump({x:0,z:0},()=>allowed);};
  advance(); allowed=false;
  await new Promise(r=>setTimeout(r,20)); assert.equal(built,0); assert.equal(q.info().pending,1);
  advance(); await new Promise(r=>setTimeout(r,15)); assert.equal(built,0);
  allowed=true; advance(); await new Promise(r=>setTimeout(r,20)); assert.equal(built,1);
});

test('a staged district publishes only when complete, and pauses when it becomes distant during play', async () => {
  let now = 0, steps = 0, assigned = null, late = 0;
  const q = createStartQueue({at:{x:0,z:0}, now:()=>now});
  function* stage() {
    for(let i=1;i<=6;i++) { steps++; now+=2; yield; }
    return 'complete district';
  }
  q.later('harbor',[4000,0],stage,r=>{assigned=r;},()=>{late++;},{stepped:true}); q.started();
  async function frame(wide,n=1) {
    for(let i=0;i<n;i++) q.pump({x:0,z:0},wide);
    await new Promise(r=>setTimeout(r,10));
  }
  await frame(true, GAP_FRAMES+1);
  assert.equal(steps,2); assert.equal(assigned,null); assert.equal(q.info().built,0);
  await frame(false,10); assert.equal(steps,2); assert.equal(assigned,null);
  await frame(true); await frame(true); await frame(true);
  assert.equal(steps,6); assert.equal(assigned,'complete district'); assert.equal(late,1);
  assert.equal(q.info().longestSliceMs,4); assert.equal(q.info().built,1);
  assert.equal(q.pending(),0);

  const nearby = createStartQueue({at:{x:4000,z:0},now:()=>now});
  let local; nearby.later('visible at spawn',[4000,0],stage,r=>{local=r;},null,{stepped:true});
  assert.equal(local,'complete district'); assert.equal(nearby.pending(),0);
});

test('visible-range prefetch starts only the bounded job while driving at the Wharf', async () => {
  const { HARBOR_PREFETCH } = await import('../harbor/index.js');
  const wharf = {x:-1293.76,z:-1377.69};
  const harbor = [-3990,-1221];
  let exercised = false, completed = false, distant = 0, now = 0;
  const q = createStartQueue({at:wharf,now:()=>now});
  function* build() { exercised = true; now+=5; yield; return 'finished'; }
  // Closer to the Wharf, but still beyond the ordinary driving radius. Even the same
  // prefetch region cannot promote this monolithic job, or starve the eligible harbor.
  q.later('closer monolithic',[-3670,-1221],()=>{distant++;},null,null,{prefetch:HARBOR_PREFETCH});
  q.later('harbor',harbor,build,()=>{completed=true;},null,{stepped:true,prefetch:HARBOR_PREFETCH});
  assert.equal(exercised,false,'visible range must not expand eager startup');
  q.started();
  async function pump(at,n) { for(let i=0;i<n;i++)q.pump(at,false); await new Promise(resolve=>setTimeout(resolve,12)); }
  await pump({x:1000,z:wharf.z},6); assert.equal(exercised,false,'outside survey plus lead');
  await pump(wharf,3); assert.equal(exercised,true); assert.equal(completed,false);
  await pump(wharf,1); assert.equal(completed,true); assert.equal(distant,0); assert.equal(q.pending(),1);
});
