import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRadioHost} from './radio-host.mjs';

function fixture(t, delayed=false){
  let release;
  const clips={plane:{kind:'art',url:'plane'},id:{kind:'station',url:'id'},forecast:{kind:'station',url:'forecast'}};
  const levels=[],sources=[];
  const context={state:'running',currentTime:2,
    createGain:()=>({gain:{value:0},connect(){}}),decodeAudioData:async()=>({duration:3}),
    createBufferSource:()=>{const s={connect(){},disconnect(){},start(){},stop(){this.stopped=true;}};sources.push(s);return s;}};
  t.mock.method(globalThis,'fetch',async()=>{if(delayed)await new Promise(r=>{release=r;});return {ok:true,arrayBuffer:async()=>new ArrayBuffer(0)};});
  const player={currentTime:12,duration:120,paused:false}, flags={muted:false};
  const host=createRadioHost(context,{}, {gain:{setTargetAtTime(v){levels.push(v);}}},player,clips,
    [{id:'plane',x:10,z:10}],()=>!flags.muted);
  return {context,player,host,flags,levels,sources,release:()=>release()};
}
const flush=()=>new Promise(r=>setImmediate(r));
test('Bay FM identifies nearby art once, ducks the current song and rotates station voices',async t=>{
  const f=fixture(t);
  f.host.update({x:10,z:10});await flush();assert.equal(f.host.status().speaking,'plane');
  assert.equal(f.levels.at(-1),.16);
  f.sources.at(-1).onended();assert.equal(f.levels.at(-1),.55);
  f.context.currentTime=12;f.host.update({x:10,z:10});await flush();assert.equal(f.host.status().spokenCount,1);
  for(const [now,id] of [[53,'id'],[106,'forecast']]){
    f.context.currentTime=now;f.host.update({x:10,z:10});await flush();
    assert.equal(f.host.status().speaking,id);f.sources.at(-1).onended();
  }
  assert.equal(f.player.currentTime,12);
});
test('muting or skipping during decode suppresses the stale break, and paused music stays quiet',async t=>{
  const f=fixture(t,true);
  f.host.update({x:10,z:10});await flush();f.host.cancel();f.flags.muted=true;
  f.release();await flush();assert.equal(f.sources.length,0);
  f.context.currentTime=90;f.host.update({x:10,z:10});await flush();assert.equal(f.host.status().spokenCount,0);
  f.flags.muted=false;f.player.paused=true;f.context.currentTime++;
  f.host.update({x:10,z:10});await flush();assert.equal(f.sources.length,0);
});
