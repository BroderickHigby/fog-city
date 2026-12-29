import { queryObjects } from 'node:v8';
import { MUSIC_LEVEL, MUSIC_DUCKED } from './mix.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRadioHost} from './radio-host.mjs';
import {createCityGuide} from './bay-fm/city-guide.mjs';
import {GENERAL_GAP_SECONDS,LINE_GAP_SECONDS} from './bay-fm/city-guide.mjs';

function fixture(t, {delayed=false, recorded=true, builtIn=false}={}){
  const spoken=[];
  let release;
  const places=[{id:'plane',place:'The plane',x:10,z:10,radius:100,text:'One two three four five six seven eight.'}];
  const general=[{id:'ident',when:'any',text:'Bay FM.'},{id:'forecast',when:'any',text:'Fog later.'}];
  const levels=[],sources=[],captions=[];
  const context={state:'running',currentTime:2,
    createGain:()=>({gain:{value:0},connect(){}}),decodeAudioData:async()=>({duration:3}),
    createBufferSource:()=>{const s={connect(){},disconnect(){},start(){},stop(){this.stopped=true;}};sources.push(s);return s;}};
  t.mock.method(globalThis,'fetch',async()=>{if(delayed)await new Promise(r=>{release=r;});return {ok:true,arrayBuffer:async()=>new ArrayBuffer(0)};});
  const player={currentTime:12,duration:120,paused:false}, flags={muted:false};
  const guide=createCityGuide({places,general});
  const host=createRadioHost(context,{}, {gain:{setTargetAtTime(v){levels.push(v);}}},()=>player,guide,()=>!flags.muted,
    {clipUrl:(who,id)=>recorded?who+'/'+id:null,onLine:line=>captions.push(line),
      speak:builtIn?(who,text,{onEnd})=>{const say={who,text,onEnd,cancelled:false,voiceName:who==='b'?'Man':'Woman',cancel(){say.cancelled=true;}};spoken.push(say);return say;}:()=>null});
  return {context,player,host,flags,levels,sources,captions,spoken,release:()=>release()};
}
const flush=()=>new Promise(r=>setImmediate(r));
const at={x:10,z:10,driving:true,weather:'clear'};
test('Bay FM tells the place fact once, ducks the song, shows the caption and leaves a long quiet',async t=>{
  const f=fixture(t);
  f.host.update(at);await flush();assert.equal(f.host.status().speaking,'plane');
  assert.equal(f.levels.at(-1),MUSIC_DUCKED);
  assert.deepEqual([f.captions.at(-1).place,f.captions.at(-1).voiced,f.captions.at(-1).host],['The plane',true,'a']);
  f.sources.at(-1).onended();assert.equal(f.levels.at(-1),MUSIC_LEVEL);assert.equal(f.captions.at(-1),null);
  f.context.currentTime=LINE_GAP_SECONDS-5;f.host.update(at);await flush();assert.equal(f.host.status().spokenCount,1,'no second line inside the gap');
  f.context.currentTime=GENERAL_GAP_SECONDS+10;f.host.update(at);await flush();
  assert.deepEqual([f.host.status().speaking,f.host.status().lastKind],['ident','general']);
  assert.deepEqual(f.host.status().played,['plane','ident']);
  assert.equal(f.player.currentTime,12);
});
test('nothing plays while the player is on foot',async t=>{
  const f=fixture(t);
  for(const now of [2,60,400]){f.context.currentTime=now;f.host.update({...at,driving:false});await flush();}
  assert.equal(f.host.status().spokenCount,0);assert.equal(f.sources.length,0);
  f.context.currentTime=401;f.host.update(at);await flush();assert.equal(f.host.status().speaking,'plane');
});
test('a line with no recording runs as a caption for its spoken length, and host B is remembered by the host',async t=>{
  const f=fixture(t,{recorded:false});
  f.host.setHost('b');
  f.host.update(at);await flush();
  assert.equal(f.sources.length,0);
  assert.deepEqual([f.host.status().speaking,f.captions.at(-1).voiced,f.captions.at(-1).host],['plane',false,'b']);
  f.context.currentTime=20;f.host.update(at);await flush();
  assert.equal(f.host.status().speaking,null);assert.equal(f.captions.at(-1),null);
});
test('muting or skipping during decode suppresses the stale line, and paused music stays quiet',async t=>{
  const f=fixture(t,{delayed:true});
  f.host.update(at);await flush();f.host.cancel();f.flags.muted=true;
  f.release();await flush();assert.equal(f.sources.length,0);
  f.context.currentTime=90;f.host.update(at);await flush();assert.equal(f.host.status().spokenCount,0);
  f.flags.muted=false;f.player.paused=true;f.context.currentTime++;
  f.host.update(at);await flush();assert.equal(f.sources.length,0);
});
test('with no recording the built-in voice reads the line: a different voice for host B, the song ducks, and the gap starts when the voice ends',async t=>{
  const f=fixture(t,{recorded:false,builtIn:true});
  f.host.setHost('b');
  f.host.update(at);await flush();
  assert.deepEqual([f.spoken.length,f.spoken[0].who,f.spoken[0].text],[1,'b','One two three four five six seven eight.']);
  assert.deepEqual([f.host.status().speaking,f.host.status().lastSource,f.host.status().lastVoiced,f.host.status().lastVoiceName],['plane','built-in',true,'Man']);
  assert.equal(f.levels.at(-1),MUSIC_DUCKED);assert.equal(f.captions.at(-1).source,'built-in');
  f.context.currentTime=6;f.host.update(at);await flush();assert.equal(f.spoken.length,1,'no second line over the first');
  f.spoken[0].onEnd(true);
  assert.equal(f.host.status().speaking,null);assert.equal(f.levels.at(-1),MUSIC_LEVEL);assert.equal(f.captions.at(-1),null);
  f.context.currentTime=6+LINE_GAP_SECONDS-1;f.host.update(at);await flush();assert.equal(f.host.status().spokenCount,1,'the quiet starts when the voice ended');
  f.context.currentTime=6+GENERAL_GAP_SECONDS+1;f.host.update(at);await flush();
  assert.deepEqual([f.spoken.length,f.spoken[1].who,f.host.status().lastKind],[2,'b','general']);
  f.host.cancel();assert.equal(f.spoken[1].cancelled,true,'mute or skip stops the built-in voice');
  assert.equal(f.host.status().speaking,null);
});
test('a built-in voice that never speaks leaves the caption up, and one that never ends is cut off',async t=>{
  const f=fixture(t,{recorded:false,builtIn:true});
  f.host.update(at);await flush();
  f.context.currentTime=3;f.spoken[0].onEnd(false);
  assert.deepEqual([f.host.status().speaking,f.host.status().lastSource,f.host.status().lastVoiced],['plane','caption',false]);
  assert.equal(f.levels.at(-1),MUSIC_LEVEL);assert.notEqual(f.captions.at(-1),null);
  f.context.currentTime=20;f.host.update(at);await flush();assert.equal(f.host.status().speaking,null);assert.equal(f.captions.at(-1),null);
  const g=fixture(t,{recorded:false,builtIn:true});
  g.host.update(at);await flush();
  g.context.currentTime=60;g.host.update({...at,driving:false});await flush();
  assert.equal(g.spoken[0].cancelled,true);assert.equal(g.host.status().speaking,null);assert.equal(g.levels.at(-1),MUSIC_LEVEL);
});

test('the guide leaves the opening bars clear even when the song duration is unknown', async t => {
  const f = fixture(t);
  f.player.duration = Infinity;
  for (const [time, ready] of [[0, 0], [.4, 4], [2, 2]]) {
    Object.assign(f.player, { currentTime: time, readyState: ready });
    f.context.currentTime++;
    f.host.update(at); await flush();
    assert.equal(f.sources.length, 0);
  }
  f.player.readyState = 4;
  f.context.currentTime++;
  f.host.update(at); await flush();
  assert.equal(f.sources.length, 1);
});
test('only audible host lines lower the engine, and cancelling releases it', async t => {
  for (const options of [{recorded:true}, {recorded:false}, {recorded:false,builtIn:true}]) {
    const f=fixture(t, options);
    assert.equal(f.host.audible(),false);
    f.host.update(at); await flush();
    assert.equal(f.host.audible(),Boolean(options.recorded || options.builtIn));
    f.host.cancel();
    assert.equal(f.host.audible(),false);
  }
});

// Count only these test doubles still reachable after a full GC. Keep the host alive
// but release the fixture's own reference to each source before measuring.
test('a played place leaves no decoded recording behind, even when an earlier host finishes decoding late', async t => {
  class Recording { duration = 3; }
  const f = fixture(t);
  const late = [];
  f.context.decodeAudioData = async () => {
    if (late.length < 12) await new Promise(resolve => late.push(resolve));
    return new Recording();
  };
  for (let i = 0; i < 12; i++) {
    f.host.update(at); await flush();
    f.host.setHost(i % 2 ? 'a' : 'b');
    f.context.currentTime++;
  }
  assert.equal(late.length, 12);
  f.host.update(at); await flush();
  assert.equal(f.captions.at(-1).host, 'a');
  f.sources.pop().onended();
  await flush();
  assert.equal(queryObjects(Recording), 0);
  for (const finish of late) finish();
  await flush();
  assert.equal(queryObjects(Recording), 0);
  assert.deepEqual(f.host.status().played, ['plane']);
  assert.equal(f.sources.length, 0);
});

test('unheard recordings survive host switches offline and both voices are released when one starts', async t => {
  class Recording {
    constructor(url) { this.url = url; this.duration = 3; }
  }
  const f = fixture(t);
  globalThis.fetch.mock.mockImplementation(async url => ({ ok: true, arrayBuffer: async () => url }));
  f.context.decodeAudioData = async url => new Recording(url);
  for (const id of ['b', 'a']) {
    f.host.update(at);
    f.host.setHost(id);
    await flush();
    f.context.currentTime++;
  }
  assert.equal(queryObjects(Recording), 2);
  assert.equal(f.host.status().heard, 0);
  globalThis.fetch.mock.mockImplementation(async () => { throw Error('offline'); });
  f.host.update(at); await flush();
  assert.equal(f.captions.at(-1).host, 'a');
  assert.equal(f.sources.at(-1).buffer.url, 'a/plane');
  assert.equal(globalThis.fetch.mock.calls.length, 2);
  f.host.cancel();
  f.sources.length = 0;
  await flush();
  assert.equal(queryObjects(Recording), 0);
  assert.deepEqual(f.host.status().played, ['plane']);
});

test('a failed decode waits ten seconds before retrying and general lines stay available offline', async t => {
  const f = fixture(t);
  let attempts = 0;
  f.context.decodeAudioData = async () => {
    if (++attempts === 1) throw Error('decode failed');
    return { duration: 3 };
  };
  f.host.update(at); await flush();
  f.context.currentTime += 9;
  f.host.update(at); await flush();
  assert.equal(attempts, 1);
  assert.equal(f.host.status().heard, 0);
  f.context.currentTime++;
  f.host.update(at); await flush();
  for (const [i, id] of ['ident', 'forecast', 'ident'].entries()) {
    f.sources.pop().onended();
    f.context.currentTime += GENERAL_GAP_SECONDS + 4;
    if (i === 2) globalThis.fetch.mock.mockImplementation(async () => { throw Error('offline'); });
    f.host.update(at); await flush();
    assert.equal(f.host.status().speaking, id);
  }
  assert.equal(attempts, 4);
  assert.deepEqual(f.host.status().played, ['plane', 'ident', 'forecast', 'ident']);
});
