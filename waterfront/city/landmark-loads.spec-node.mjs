import test from 'node:test';
import assert from 'node:assert/strict';
import { createLandmarkLoads } from './landmark-loads.mjs';
const tick = () => new Promise(resolve => setImmediate(resolve));
test('visible and untracked landmarks bypass holds, including a site the camera turns towards', async () => {
  const visible=new Set(['skyline']), seen=[];
  const q=createLandmarkLoads({sites:new Map([['off',{id:'off',d:3200}],['skyline',{id:'skyline',d:3500}]]),request:async id=>{seen.push(id);return id},relevant:s=>visible.has(s.id)});
  const off=q.load('off');
  assert.deepEqual(await Promise.all([q.load('near'),q.load('skyline')]),['near','skyline']);
  q.pump();assert.deepEqual(seen,['near','skyline']);
  visible.add('off');q.pump();assert.equal(await off,'off');
  await tick();assert.equal(q.busy(),false);assert.equal(q.needsView(),false);
});
test('background landmarks start nearest first, at most two in flight, one admission per pump', async () => {
  let t=0;const started=[], handlers=new Map();
  const q=createLandmarkLoads({sites:new Map(['c','a','b'].map((id,i)=>[id,{d:[2000,900,1300][i]}])),request:id=>{started.push(id);return new Promise(resolve=>handlers.set(id,resolve))},relevant:()=>false,now:()=>t});
  const all=Promise.all(['c','a','b'].map(id=>q.load(id)));
  q.pump();await tick();assert.deepEqual(started,[]);
  t=9000;q.pump();await tick();assert.deepEqual(started,['a']);
  q.pump();q.pump();await tick();assert.deepEqual(started,['a','b']);
  handlers.get('a')('a');await tick();q.pump();await tick();assert.deepEqual(started,['a','b','c']);
  handlers.get('c')('c');handlers.get('b')('b');assert.deepEqual(await all,['c','a','b']);
});
test('race and full-scene requests release remaining work and disposing rejects held requests', async () => {
  const q=createLandmarkLoads({sites:new Map([['far',{d:2000}]]),request:async ()=>'loaded',relevant:()=>false});
  const r=q.load('far');q.flush();assert.equal(await r,'loaded');
  const s=q.load('far');q.dispose();await assert.rejects(s,/disposed/);
});
