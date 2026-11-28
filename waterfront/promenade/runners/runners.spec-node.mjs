// node --test waterfront/promenade/runners/runners.spec-node.mjs
// The promenade's runners: how joggers move on the real Marina Green strip (gait.mjs through the
// crowd), and the running-clothes models they are drawn with (models/*.glb, index.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {trimJunctionCurbs} from '../../embarcadero/curbs.mjs';
import {prepareWorld} from '../../world.mjs';
import {makeCurbs} from '../../curbs.mjs';
import {spawnCab} from '../../journey.mjs';
import {propsFromStreetDetail} from '../../../src/sim/props.ts';
import {paletteTable} from '../../../assets/blender/runtime/humanoid-vat.ts';
import {createCrowd,stepCrowd,DT} from '../crowd.mjs';
import {JOG,jogSteer,runAhead} from './gait.mjs';

const read=f=>fs.readFileSync(new URL('../../../public/tiles/sf/'+f,import.meta.url));
const json=f=>JSON.parse(read(f));
const {world,route,roads}=prepareWorld(read('world.colliders.bin'),json('roads.json'),json('boundary.json'));
world.props=propsFromStreetDetail({furniture:json('street-furniture.json'),trees:json('street-trees.json'),signs:json('street-signs.json')});
const curbs=trimJunctionCurbs(makeCurbs(route,roads,world),{roads,world});
const wrap=a=>Math.atan2(Math.sin(a),Math.cos(a));

function marinaRun(s,seconds){
  const state=createCrowd(route,world,curbs),car={...spawnCab(world,route,s),speed:0};
  const joggers=state.people.filter(w=>w.jog&&state.tracks[w.track].area==='marina'&&Math.hypot(w.x-car.x,w.z-car.z)<200);
  const rec=new Map(joggers.map(w=>[w.id,[]]));
  for(let t=0;t<seconds*60;t++){
    stepCrowd(state,car,null);
    for(const w of joggers)rec.get(w.id).push({u:w.u,v:w.v,h:w.heading,mode:w.mode,dodge:!!w.dodge,timer:w.timer});
  }
  return {state,joggers,rec};
}

test('Marina joggers: no dead stops from running pace, no weaving, no flicking round',()=>{
  const {joggers,rec}=marinaRun(4950,90);
  assert(joggers.length>=8,'a Marina with runners: '+joggers.length);
  let quick=0,minutes=0,turns=0,longestTurn=0;
  for(const [id,r] of rec){
    let lastSign=0,lastFlip=-1e9,turnStart=-1;
    minutes+=r.length*DT/60;
    for(let i=1;i<r.length;i++){
      const a=r[i-1],b=r[i];
      if(a.dodge||b.dodge)continue;
      const drop=a.v-b.v;
      // Pace eases down; only a kerb that is not clear stops a runner, from its checking pace.
      if(drop>.5)assert(b.mode==='wait'&&a.v<=JOG.checkPace+.45,`jogger ${id} lost ${drop.toFixed(2)} m/s in a tick (${a.mode}>${b.mode} at ${a.v.toFixed(2)})`);
      if(b.mode==='walk'&&a.mode==='walk'){
        const du=(b.u-a.u)/DT,sign=Math.abs(du)>.05?Math.sign(du):0;
        if(sign&&lastSign&&sign!==lastSign){if(i-lastFlip<1.5/DT)quick++;lastFlip=i;}
        if(sign)lastSign=sign;
        // Heading follows the motion: never more than a tenth of a turn in one tick while running a line.
        if(a.v>1&&b.v>1)assert(Math.abs(wrap(b.h-a.h))<.6,`jogger ${id} snapped round ${wrap(b.h-a.h).toFixed(2)} rad`);
      }
      if(b.mode==='turn'&&a.mode!=='turn'){turns++;turnStart=i;}
      if(a.mode==='turn'&&b.mode!=='turn'&&turnStart>=0)longestTurn=Math.max(longestTurn,(i-turnStart)*DT);
    }
  }
  assert(quick/minutes<2.5,'quick lateral reversals per jogger-minute: '+(quick/minutes).toFixed(2));
  assert(turns>0,'some runners reach the end of the strip and turn');
  assert(longestTurn<=JOG.turnMax+.1,'a runner turns round in about a second, not three: '+longestTurn.toFixed(2));
});

test('Marina Boulevard runners include both local kits and the original outfits',()=>{
  const state=createCrowd(route,world,curbs);
  const local=state.people.filter(w=>w.runnerOutfit);
  assert(local.length>4);
  for(const w of local)assert(w.jog&&state.tracks[w.track].area==='marina');
  const marina=state.people.filter(w=>w.jog&&state.tracks[w.track].area==='marina');
  const outfits=new Set(marina.map(w=>w.runnerOutfit));
  assert(outfits.has(undefined));
  for(const outfit of ['shirtless-shorts','tank-shorts']){
    assert(marina.filter(w=>w.runnerOutfit===outfit).length>=3);
  }
});

test('a jogger behind a slower walker on a free strip passes them without braking or weaving',()=>{
  const state=createCrowd(route,world,curbs,{density:0});
  const track=state.tracks.find(t=>t.area==='marina'&&t.kind==='strip');
  const run=track.runs.reduce((best,r)=>r[1]-r[0]>best[1]-best[0]?r:best);
  const s0=run[0]+5;
  const mk=(id,props)=>({id,track:track.id,run:track.runs.indexOf(run),s:s0,u:1.2,dir:1,uPref:1.2,pref:1.3,v:1.3,mode:'walk',x:0,z:0,heading:0,base:0,dodge:null,jog:false,dog:false,leader:-1,mate:-1,rng:id+1,timer:0,...props});
  const walker=mk(0,{s:s0+9,u:1.55,uPref:1.55});
  const jogger=mk(1,{jog:true,pref:3,v:3,u:1.55,uPref:1.55});
  state.people=[walker,jogger];
  const env={a:.38,b:1.97,blocked:()=>Infinity,maxCrossing:24};
  let minV=Infinity,flips=0,lastSign=0,passed=false,maxLat=0;
  for(let t=0;t<12*60;t++){
    walker.s+=walker.v*DT;state.tick++;
    const u0=jogger.u;jogSteer(state,jogger,track,env);
    const du=jogger.u-u0,sign=Math.abs(du)/DT>.05?Math.sign(du):0; // a visible sideways step (5 cm/s)
    if(sign&&lastSign&&sign!==lastSign)flips++;if(sign)lastSign=sign;
    maxLat=Math.max(maxLat,Math.abs(du)/DT);
    if(!passed)minV=Math.min(minV,jogger.v);
    if(jogger.s>walker.s+2)passed=true;
  }
  assert(passed,'the jogger got past');
  assert(minV>2.6,'no braking for a person it can pass: min '+minV.toFixed(2));
  assert(flips<=1,'out and back once at most: '+flips);
  assert(maxLat<=JOG.latMax+1e-6,'sideways no faster than '+JOG.latMax+': '+maxLat.toFixed(2));
});

test('runAhead tells a driveway from a street crossing and a dead end',()=>{
  const track={kind:'strip',runs:[[0,100],[101.8,200],[217,300]]};
  assert.equal(runAhead({run:0,dir:1,s:90},track,24).kind,'gap');
  assert.equal(runAhead({run:1,dir:1,s:150},track,24).kind,'crossing');
  assert.equal(runAhead({run:2,dir:1,s:250},track,24).kind,'end');
  assert.equal(runAhead({run:0,dir:-1,s:50},track,24).kind,'end');
});

// ---- the models
function glb(file){
  const b=fs.readFileSync(file),len=b.readUInt32LE(12);
  return JSON.parse(b.subarray(20,20+len).toString('utf8'));
}
const spec=JSON.parse(fs.readFileSync(new URL('./build/runners.json',import.meta.url)));

test('ten runner models: the crowd layout, a Rocketbox skeleton, run/walk/idle, the MIT notice',()=>{
  assert.equal(spec.characters.length,10);
  for(const c of spec.characters){
    const file=new URL(`./models/${c.id}.glb`,import.meta.url);
    assert(fs.existsSync(file),c.id+' model');
    const doc=glb(file);
    const skinned=doc.meshes.length;
    assert(skinned>=1&&skinned<=3,`${c.id}: body/face/hair meshes (${skinned})`);
    assert(doc.skins?.length===1&&doc.nodes.some(n=>n.name==='Bip01_Pelvis'||n.name==='Bip01 Pelvis'),c.id+' Rocketbox skeleton');
    const clips=new Set(doc.animations.map(a=>a.name));
    for(const k of ['idle','walk','run'])assert(clips.has(k),`${c.id} ${k} clip`);
    assert.match(doc.asset.copyright,/MIT License[\s\S]*Microsoft/,c.id+' licence notice');
    const root=doc.nodes.find(n=>n.extras?.runner);
    assert.equal(root.extras.runner,c.id);
    assert(root.extras.runSpeedMps>2.6&&root.extras.runSpeedMps<3.6,c.id+' run clip speed');
    // The crowd's compaction (crowd-avatar-compact.ts) accepts at most 512-pixel images.
    for(const img of doc.images){
      const view=doc.bufferViews[img.bufferView];
      const bin=fs.readFileSync(file),start=20+bin.readUInt32LE(12)+8+(view.byteOffset??0);
      const bytes=bin.subarray(start,start+view.byteLength);
      const size=img.mimeType==='image/png'?[bytes.readUInt32BE(16),bytes.readUInt32BE(20)]:jpegSize(bytes);
      assert(size[0]<=512&&size[1]<=512,`${c.id} image ${img.name} ${size}`);
    }
  }
});
function jpegSize(b){
  for(let i=2;i<b.length;){
    if(b[i]!==0xff){i++;continue;}
    const m=b[i+1],len=b.readUInt16BE(i+2);
    if(m>=0xc0&&m<=0xc3)return [b.readUInt16BE(i+7),b.readUInt16BE(i+5)];
    i+=2+len;
  }
  return [Infinity,Infinity];
}

test('far runners wear the near runner\'s colours: a palette row per runner, matching hair and skin',async()=>{
  // index.js loads the near renderer (three.js); read its table without a browser.
  const src=fs.readFileSync(new URL('./index.js',import.meta.url),'utf8');
  const ids=[...src.matchAll(/\{id:'([a-z-]+)',url:new URL\('\.\/models\/([a-z-]+)\.glb'/g)];
  assert.equal(ids.length,10);
  for(const [,id,file] of ids)assert.equal(id,file);
  assert.deepEqual(ids.map(m=>m[1]).sort(),spec.characters.map(c=>c.id).sort());
  const meta=JSON.parse(fs.readFileSync(new URL('../../../public/models/humanoid-vat.json',import.meta.url)));
  const vat=[...src.matchAll(/vat:\{top:'(#[0-9a-f]{6})',bottom:'(#[0-9a-f]{6})',shoes:'(#[0-9a-f]{6})',outer:'(#[0-9a-f]{6})',accent:'(#[0-9a-f]{6})',sole:'(#[0-9a-f]{6})'\},skin:(\d),hair:'([a-z_]+)'/g)];
  assert.equal(vat.length,10);
  for(const [i,m] of vat.entries())meta.palette.outfits['runner_'+ids[i][1]]={top:m[1],bottom:m[2],shoes:m[3],outer:m[4],accent:m[5],sole:m[6]};
  const table=paletteTable(meta);
  for(const [i,m] of vat.entries()){
    assert(table.hair.includes(m[8]),'hair '+m[8]);
    assert(+m[7]<table.skins,'skin '+m[7]);
    const row=table.rowOf('runner_'+ids[i][1],m[8],+m[7]);
    assert(Number.isInteger(row)&&row>=0&&row<table.rows.length);
  }
});
