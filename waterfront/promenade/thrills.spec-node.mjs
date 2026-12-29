// node --test waterfront/promenade/thrills.spec-node.mjs
// The busy sidewalks of a computer and the people who look, cheer and film when a car comes past fast (thrills.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {trimJunctionCurbs} from '../embarcadero/curbs.mjs';
import {prepareWorld} from '../world.mjs';
import {makeCurbs} from '../curbs.mjs';
import {spawnCab,DT} from '../journey.mjs';
import {propsFromStreetDetail} from '../../src/sim/props.ts';
import {solidAt} from './places.mjs';
import {createCrowd,stepCrowd,crowdDigest} from './crowd.mjs';
import {cheerHop,thrillKind,thrillWeight,FAST_MPS} from './thrills.mjs';
import streetActs from '../park-life/street-acts.json' with {type:'json'};

const read=f=>fs.readFileSync(new URL('../../public/tiles/sf/'+f,import.meta.url));
const json=f=>JSON.parse(read(f));
const {world,route,roads}=prepareWorld(read('world.colliders.bin'),json('roads.json'),json('boundary.json'));
world.props=propsFromStreetDetail({furniture:json('street-furniture.json'),trees:json('street-trees.json'),signs:json('street-signs.json')});
const curbs=trimJunctionCurbs(makeCurbs(route,roads,world),{roads,world});
const acts=streetActs.map(({x,z,radius})=>({x,z,r:radius*.92,kind:'act'}));
const make=()=>createCrowd(route,world,curbs,{busy:true,lively:true,obstacles:acts});
/** Drives the car straight along the route from s0 at `v` for `seconds`; `each(tick,car)` after every step. */
function pass(state,s0,v,seconds,each){
  for(let i=0;i<seconds/DT;i++){
    const car={...spawnCab(world,route,s0+v*i*DT),speed:v};
    stepCrowd(state,car,null);each?.(i,car);
  }
}

test('a busy sidewalk has more than twice the people, all on open ground, and the first ones stay as they are',()=>{
  const plain=createCrowd(route,world,curbs,{lively:true}),busy=createCrowd(route,world,curbs,{busy:true,lively:true});
  assert(busy.people.length>plain.people.length*2.2,`${plain.people.length} to ${busy.people.length}`);
  assert(!plain.people.some(w=>w.busy));
  // (the last ones of the plain crowd find a place among those who came with the busy sidewalks)
  const moved=plain.people.filter((w,i)=>busy.people[i].x!==w.x||busy.people[i].z!==w.z).length;
  assert(moved<plain.people.length*.08,`${moved} of ${plain.people.length} stand elsewhere`);
  for(const w of busy.people)assert(!solidAt(world,w.x,w.z,.2),`person ${w.id} stands inside something`);
});

test('a fast car makes people near the curb look, cheer and film; a slow one does not',()=>{
  const slow=make();pass(slow,480,FAST_MPS-4,6,()=>assert(!slow.people.some(w=>w.thrill)));
  const state=make(),kinds=new Set(),seen=new Map();
  pass(state,480,24,8,(i,car)=>{
    for(const w of state.people){
      if(!w.thrill||state.tick<w.thrill.start)continue;
      kinds.add(w.thrill.kind);
      const first=seen.get(w.id)??{u:w.u,back:w.thrill.back};
      first.last=w.u;first.track=state.tracks[w.track];first.s=w.s;seen.set(w.id,first);
      assert(!solidAt(world,w.x,w.z,.2),`person ${w.id} is inside something`);
      assert(!w.jog&&!w.onFare);
    }
  });
  assert.deepEqual([...kinds].sort(),['cheer','film','look']);
  assert(seen.size>=12,`${seen.size} people react`);
  for(const [id,p] of seen)assert(p.last>=p.u-.35,`person ${id} moves toward the car: ${p.u.toFixed(2)} to ${p.last.toFixed(2)}`);
  // and they all go on afterwards
  const car={...spawnCab(world,route,480+24*8),speed:0};
  for(let i=0;i<6/DT;i++)stepCrowd(state,car,null);
  assert(!state.people.some(w=>w.thrill),'nobody stays in the pose');
});

test('people walk round the street acts',()=>{
  const state=make(),car={...spawnCab(world,route,60),speed:0};
  let inside=0,samples=0;
  for(let i=0;i<40/DT;i++){
    stepCrowd(state,car,null);
    if(i<10/DT||i%60)continue;
    for(const w of state.people)if(Math.hypot(w.x-car.x,w.z-car.z)<150&&!w.dodge&&!w.onFare){samples++;if(acts.some(a=>Math.hypot(a.x-w.x,a.z-w.z)<a.r-.4))inside++;}
  }
  assert(samples>500&&inside<samples*.02,`${inside} of ${samples}`);
});

test('the same drive gives the same crowd',()=>{
  const a=make(),b=make();
  pass(a,480,24,4);pass(b,480,24,4);
  assert.equal(crowdDigest(a),crowdDigest(b));
});

test('arms go up and come down smoothly, and only a cheer hops',()=>{
  const kinds=[0,0,0];for(let i=0;i<900;i++)kinds[['cheer','film','look'].indexOf(thrillKind(i))]++;
  assert(kinds.every(n=>n>150),kinds.join());
  let last=0;
  for(let tick=0;tick<=240;tick++){
    const w={id:3,thrill:{kind:'cheer',start:20,end:220}},k=thrillWeight(w,tick),hop=cheerHop(w,tick);
    assert(Math.abs(k-last)<.09&&k>=0&&k<=1);last=k;
    assert(hop>=0&&hop<.14);
    assert.equal(cheerHop({id:3,thrill:{...w.thrill,kind:'film'}},tick),0);
  }
  assert.equal(last,0);
});

test('people on the sidewalk turn to a loud thing at a point, and those out of reach do not',()=>{
  const state=make(),car={...spawnCab(world,route,480),speed:0};
  for(let i=0;i<30;i++)stepCrowd(state,car,null);
  const at={x:car.x,z:car.z,radius:40},within=state.people.filter(w=>Math.hypot(w.x-at.x,w.z-at.z)<at.radius).length;
  state.louds=[at];stepCrowd(state,car,null);
  const first=state.people.filter(w=>w.thrill);
  assert(first.length>within*.3&&first.length<=within,`${first.length} of ${within}`);
  for(let i=0;i<2/DT;i++)stepCrowd(state,car,null);
  const turned=first.filter(w=>w.thrill);
  assert(turned.length>first.length*.6);
  for(const w of turned)assert(Math.cos(Math.atan2(at.x-w.x,w.z-at.z)-w.heading)>.8,`person ${w.id} looks away`);
  for(let i=0;i<5/DT;i++)stepCrowd(state,car,null);
  assert(!state.people.some(w=>w.thrill),'they go on');
});
