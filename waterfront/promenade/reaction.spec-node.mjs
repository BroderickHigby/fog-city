// node --test waterfront/promenade/reaction.spec-node.mjs
// When people on foot react to the cab: not to a cab passing down its lane or braking short of
// them, but to one coming at them, each at their own moment, and at once when it is serious.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {vehicleOfCar,sweepHit,boxDistance,DODGE_PROFILE,REACT_S} from '../../src/sim/dodge.ts';
import {CAR,makeCar} from '../../src/sim/car.ts';
import {DT} from '../../src/sim/contract.ts';
import {meshGroundHeight} from '../../src/sim/world.ts';
import {propsFromStreetDetail} from '../../src/sim/props.ts';
import {prepareWorld,prepareStreetDetail} from '../world.mjs';
import {makeCurbs} from '../curbs.mjs';
import {trimJunctionCurbs} from '../embarcadero/curbs.mjs';
import {makeIntersections} from '../intersections.mjs';
import {spawnCab,advanceCab,tourInput} from '../journey.mjs';
import {cabThreat,crosswalkThreat,walkConflict,watchCab,brakingSeen,personalTiming,LAG_S,SUSTAIN_TICKS,WINDOW_SPAN_S} from './reaction.mjs';
import {createCrowd,stepCrowd} from './crowd.mjs';
import {createCrosswalks} from './crosswalks.mjs';
import {framePoint} from './places.mjs';

const PERSON=DODGE_PROFILE.person;

/** A cab driven kinematically from `car` for `ticks`: braking `decel` m/s^2 to a stop, turning `yaw` rad/s (either may be a function of the tick); yields [car, vehicle]. */
function* drive(car,ticks,{decel=0,yaw:turn=0,lateral=0}={}){
  let prev=null;
  for(let i=0;i<ticks;i++){
    const a=typeof decel==='function'?decel(i):decel,yaw=typeof turn==='function'?turn(i):turn;
    const speed=Math.max(0,car.speed-a*DT),heading=car.heading+yaw*DT;
    const fx=Math.sin(heading),fz=-Math.cos(heading),d=(car.speed+speed)/2*DT;
    prev=car;
    car={...car,speed,heading,yawRate:speed>0?yaw:0,lateral,x:car.x+fx*d-fz*lateral*DT,z:car.z+fz*d+fx*lateral*DT};
    yield [car,vehicleOfCar('cab',car,prev)];
  }
}
const cabAt=(x,z,heading,speed)=>({...makeCar(x,z,heading,0),speed});

test('a person has their own reaction time and patience, the same every run',()=>{
  const all=[...Array(200).keys()].map(personalTiming);
  for(const p of all){
    assert.ok(p.lag>=LAG_S[0]&&p.lag<=LAG_S[1]);
    assert.ok(p.sustain>=SUSTAIN_TICKS[0]&&p.sustain<=SUSTAIN_TICKS[1]&&Number.isInteger(p.sustain));
  }
  assert.deepEqual(personalTiming(17),personalTiming(17));
  const lags=all.map(p=>p.lag);
  assert.ok(Math.max(...lags)-Math.min(...lags)>.3,'reaction times differ from person to person');
  assert.equal(new Set(all.map(p=>p.sustain)).size,SUSTAIN_TICKS[1]-SUSTAIN_TICKS[0]+1);
  for(const p of all)assert.ok(p.window<=REACT_S&&p.window>=REACT_S-WINDOW_SPAN_S);
});

test('people track the braking they see tick to tick, and start over after a gap',()=>{
  const w={id:1};
  let car=cabAt(0,0,0,12),m;
  for(const [c,v] of drive(car,20,{decel:5})){m=watchCab(w,v.x,v.z,v.speed);car=c;}
  assert.ok(Math.abs(m.decel-5)<.2,'sees the cab braking at 5 m/s^2: '+m.decel);
  assert.ok(Math.abs(brakingSeen(m)-5*.95)<.25);
  // The cab placed somewhere else (a respawn, or the person was away): nothing is assumed.
  m=watchCab(w,car.x+40,car.z,car.speed);
  assert.equal(m.fresh,false);assert.equal(brakingSeen(m),0);assert.equal(m.n,0);
  // Speeding up is never counted as braking.
  for(const [,v] of drive(cabAt(0,0,0,6),20,{decel:-3}))m=watchCab(w,v.x,v.z,v.speed);
  assert.equal(brakingSeen(m),0);
});

test('a cab passing straight down its lane beside the sidewalk sends nobody running',()=>{
  // People 1.3 m and 2 m from the side of a cab at 12 m/s, and 2 m from one weaving in its lane
  // (lane keeping: up to 0.06 rad/s either way every second).
  const weave=i=>.06*Math.sin(Math.PI*i*DT);
  for(const [gap,yaw] of [[1.3,0],[2,0],[2,weave]]){
    const w={id:3,x:CAR.halfWidth+gap,z:0};
    let wide=false;
    for(const [,v] of drive(cabAt(0,40,0,12),60*7,{yaw})){
      assert.equal(cabThreat(v,w),null,`gap ${gap} m${yaw?', weaving':''}`);
      const hit=sweepHit(v,w.x,w.z,PERSON.margin);if(hit&&hit.t<=REACT_S)wide=true;
    }
    // (The dodge's own footprint, its hardest turn and 1 m/s spread, would have sent them.)
    assert.ok(wide,'the full footprint reached them at gap '+gap);
  }
});

test('a cab braking to a stop short of someone in its way is no threat; the same cab not braking is',()=>{
  // Cruising north at 10 m/s for 1 s, then braking at 3 m/s^2: it stops with its nose 3 m short of them.
  const brakeZ=20,stopZ=brakeZ-10*10/(2*3),pz=stopZ-CAR.halfLength-3;
  const run=(decel)=>{
    const w={id:5,x:0,z:pz};let first=null,closest=Infinity;
    for(const [car,v] of drive(cabAt(0,brakeZ+10,0,10),60*9,{decel:i=>i<60?0:decel})){
      const gap=boxDistance(w.x,w.z,car.x,car.z,0,-1,CAR.halfLength,CAR.halfWidth);
      closest=Math.min(closest,gap);
      if(first===null&&cabThreat(v,w))first=gap;
    }
    return {first,closest};
  };
  const stops=run(3);
  assert.ok(stops.closest>2.5,'it stops short: '+stops.closest.toFixed(2));
  assert.equal(stops.first,null,'nobody runs from a cab braking short of them');
  const goes=run(0);
  assert.ok(goes.first>8,'a cab not braking sends them while it is still metres away: '+goes.first);
});

test('a cab coming at people: everyone in its way goes in time for their own dive, and at once when it is serious',()=>{
  // In its way, and 0.3 m outside its side: the dive to a landing clear of the dodge's full
  // footprint takes longer than the run out of its path, so nobody waits for their reaction time.
  for(const [x,earliest] of [[0,1.3],[CAR.halfWidth+.3,1.2]]){
    for(let id=0;id<24;id++){
      const w={id,x,z:-30};let at=null;
      for(const [,v] of drive(cabAt(0,30,0,10),60*6)){const hit=cabThreat(v,w);if(hit){at=hit.t;break;}}
      assert.ok(at!==null&&at<=REACT_S,'person '+id+' reacts');
      assert.ok(at>=earliest-1e-9,`person ${id} at ${x.toFixed(2)} m goes in time: ${at}`);
    }
  }
  // A cab seen for the first time 0.6 s away (it came round a corner): no waiting, no reaction time.
  for(const id of [0,1,2,3]){
    const w={id,x:0,z:0},[[,v]]=[...drive(cabAt(0,6+CAR.halfLength+PERSON.margin,0,10),1)];
    assert.ok(cabThreat(v,w),'serious danger is acted on at once ('+id+')');
  }
});

test('a cab turning on its tyres is seen to follow its turn, not to go straight on; one sliding can go straight',()=>{
  // Turning left at 8 m/s, 0.4 rad/s: someone 12 m straight ahead, on the outside of the turn.
  const w={id:9,x:.5,z:-12};
  for(const [,v] of drive(cabAt(0,0,0,8),40,{yaw:-.4}))assert.equal(cabThreat(v,w),null);
  // The same cab sliding: its velocity straight at them, its nose 0.25 rad left of it.
  const s={id:9,x:0,z:-12},slip=.25;
  let went=false,prev=null;
  for(let i=0;i<40&&!went;i++){
    const car={...cabAt(0,-8*i*DT,-slip,8*Math.cos(slip)),lateral:8*Math.sin(slip),yawRate:-.4};
    went=!!cabThreat(vehicleOfCar('cab',car,prev),s);prev=car;
  }
  assert.ok(went,'a sliding cab heading at them still sends them');
});

test('a walker on a crosswalk keeps going for a cab yielding short of them, not for one that will not stop',()=>{
  // The walker crosses x -4 to 4 along z = 0; the cab comes north along x = 0 at 12 m/s (2 m/s crawling).
  const run=({decel,stopShort,v0=12,z0=40})=>{
    const w={id:700001,x:-4,z:0},to={x:4,z:0},stopZ=CAR.halfLength+stopShort;
    let car={x:0,z:z0,heading:0,speed:v0},braking=false;
    for(let tick=0;tick<60*9;tick++){
      const left=car.z-stopZ;
      if(decel>0&&car.speed>0&&(braking||car.speed*car.speed/(2*decel)>=left)){braking=true;car.speed=Math.max(0,car.speed-Math.min(decel*1.3,car.speed*car.speed/(2*Math.max(.01,left)))*DT);}
      car.z-=car.speed*DT;
      if(crosswalkThreat(w,to,car,1.33,1.6))return {tick,gap:car.z-CAR.halfLength-w.z,speed:car.speed};
      const d=Math.hypot(to.x-w.x,to.z-w.z);if(d>1e-6){const k=Math.min(1,1.33*DT/d);w.x+=(to.x-w.x)*k;w.z+=(to.z-w.z)*k;}
    }
    return null;
  };
  // Yields that start braking more than 1.6 s out (the walker's horizon), and a crawl.
  for(const decel of [2.5,3.5])assert.equal(run({decel,stopShort:2}),null,'yield at '+decel+' m/s^2');
  assert.equal(run({decel:2,stopShort:1.5,v0:2,z0:16}),null,'a crawl that stops short');
  const late=run({decel:3.5,stopShort:-3});
  assert.ok(late&&late.gap>1.5,'a cab that will stop across their way sends them: '+JSON.stringify(late));
  const none=run({decel:0,stopShort:0});
  assert.ok(none&&none.gap>8,'a cab not braking sends them early: '+JSON.stringify(none));
  // A cab stopped right across the walk is a conflict too.
  const w={id:700002,x:-3,z:0},stopped={x:0,z:0,heading:0,speed:0};
  let held=false;for(let i=0;i<10&&!held;i++)held=crosswalkThreat(w,{x:4,z:0},stopped,1.33,1.6);
  assert.ok(held);
  assert.equal(walkConflict({x:-4,z:0},{x:4,z:0},{x:0,z:30,heading:0,speed:12},1.33,0,1.6),null,'1.6 s is the horizon');
});

// ------------------------------------------------------------------ on the real North Piers sidewalk
const read=f=>fs.readFileSync(new URL('../../public/tiles/sf/'+f,import.meta.url));
const json=f=>JSON.parse(read(f));
const {world,route,roads}=prepareWorld(read('world.colliders.bin'),json('roads.json'),json('boundary.json'));
const {markings,furniture,signs}=prepareStreetDetail({markings:json('street-markings.json'),furniture:json('street-furniture.json'),signs:json('street-signs.json')});
world.props=propsFromStreetDetail({furniture,signs,trees:json('street-trees.json')});
const curbs=trimJunctionCurbs(makeCurbs(route,roads,world),{roads,world});
const clearOf=(car,p)=>boxDistance(p.x,p.z,car.x,car.z,Math.sin(car.heading),-Math.cos(car.heading),CAR.halfLength,CAR.halfWidth);

/** Drive through the North Piers crowd; new reactions (not a dive re-aimed) with how close the cab really came to where they stood. */
function northPiers(s0,ticks,input,speed0,until=()=>false){
  const state=createCrowd(route,world,curbs);
  let car={...spawnCab(world,route,s0),speed:speed0};
  const poses=[],reactions=[],phase=new Map(),count=new Map(state.people.map(w=>[w.id,w.dodges]));
  let minClear=Infinity;
  for(let t=0;t<ticks;t++){
    const pos=route.nearest(car.x,car.z);
    car=advanceCab(world,car,input(car,pos));
    stepCrowd(state,car,null);poses.push(car);
    for(const w of state.people){
      if(Math.abs(w.x-car.x)<6&&Math.abs(w.z-car.z)<6)minClear=Math.min(minClear,clearOf(car,w));
      const before=phase.get(w.id)??null;phase.set(w.id,w.dodge?.phase??null);
      if(w.dodges===count.get(w.id))continue;count.set(w.id,w.dodges);
      if(w.dodge&&!w.dodge.leap&&before!=='dive')reactions.push({t,x:w.dodge.sx,z:w.dodge.sz,area:state.tracks[w.track].area});
    }
    if(until(car,pos))break;
  }
  for(const r of reactions){r.stay=Infinity;for(let k=r.t;k<Math.min(poses.length,r.t+240);k++)r.stay=Math.min(r.stay,clearOf(poses[k],r));}
  return {state,reactions,minClear,needless:reactions.filter(r=>r.stay>=PERSON.margin)};
}

test('North Piers: a straight pass in either lane sends almost nobody aside, and nobody is touched',()=>{
  for(const [lane,speed,most] of [[null,12,0],[null,15,1],[s=>route.street(s).width/2-1.55,12,6]]){
    // (route metre 1,396: the place of 1,406 before the Embarcadero's median joins of 2026-11-29)
    const r=northPiers(1396,Math.ceil(810/speed/DT),(car,pos)=>tourInput(route,car,pos,null,speed,lane?.(pos.s)),speed);
    assert.ok(r.needless.length<=most,`${lane?'curb':'centre'} lane at ${speed} m/s: ${r.needless.length} needless reactions`);
    assert.equal(r.state.stats.overrides,0);
    assert.ok(r.minClear>.75,'nobody brushed: '+r.minClear.toFixed(2));
  }
});

test('North Piers: pulling in to the curb, braking, sends nobody aside',()=>{
  for(const at of [1594,1780,1969]){
    const stop={...route.at(at,route.street(at).width/2-1.1),s:at};
    const r=northPiers(at-150,60*20,(car,pos)=>tourInput(route,car,pos,stop,14),14);
    assert.equal(r.reactions.length,0,'pull-in at '+at);
    assert.equal(r.state.stats.overrides,0);
  }
});

test('North Piers: a cab driven along the sidewalk at people still gets everyone out of its way on foot',()=>{
  const state=createCrowd(route,world,curbs);
  const track=state.tracks.find(t=>t.area==='north-piers'&&t.kind==='strip');
  // (route metre 1,978: the place of 2,000 before the Embarcadero's median joins of 2026-11-29)
  let s=1978;
  while(state.people.some(w=>{const q=framePoint(track.frame,s,1.2,{});return Math.hypot(w.x-q.x,w.z-q.z)<18;}))s-=2;
  const p=framePoint(track.frame,s,1.2,{}),lane=route.street(s).width/2+1.2;
  let car={...makeCar(p.x,p.z,Math.atan2(p.tx,-p.tz),meshGroundHeight(world,p.x,p.z)),speed:9},minClear=Infinity;
  let runningSteps=0;
  for(let t=0;t<60*9;t++){
    car=advanceCab(world,car,tourInput(route,car,route.nearest(car.x,car.z),null,9,lane));
    stepCrowd(state,car,null);
    for(const w of state.people) {
      if(w.dodge?.phase!=='dive'||w.dodge.leap||w.dodge.t<16||w.v<2.4)continue;
      const forward=(Math.sin(w.heading)*w.dodge.vx-Math.cos(w.heading)*w.dodge.vz)/w.v;
      assert.ok(forward>Math.cos(Math.PI/6),'a running pedestrian faces their direction of travel');
      runningSteps++;
    }
    for(const w of state.people)if(Math.abs(w.x-car.x)<6&&Math.abs(w.z-car.z)<6)minClear=Math.min(minClear,clearOf(car,w));
  }
  assert.ok(runningSteps>30,'exercise moving escapes past the initial pivot');
  assert.ok(state.stats.dodges>=8,'people dodged: '+state.stats.dodges);
  assert.equal(state.stats.overrides,0,'the dodge, not the last-resort shove, does the work');
  assert.ok(minClear>.45,'nobody inside the cab or its override clearance ('+minClear.toFixed(2)+' m)');
});

test('waterfront crosswalk walkers keep walking for a yielding cab and still evade one that does not brake',()=>{
  const intersections=makeIntersections(roads,json('signals.json'),markings,furniture);
  const service=createCrosswalks({world,route,curbs,markings,intersections,low:false});
  assert.ok(service.sites.length>=3);
  for(const site of service.sites.slice(0,4)){
    for(const [decel,stopShort,want] of [[5,2,false],[0,0,true]]){
      service.reset();
      const lane=route.at(site.s,route.lane(site.s)),fx=Math.sin(lane.heading),fz=-Math.cos(lane.heading);
      const lat=p=>-(p.x-lane.x)*fz+(p.z-lane.z)*fx,along=p=>(p.x-lane.x)*fx+(p.z-lane.z)*fz;
      const w=service.people.find(p=>p.site===site);
      for(const o of service.people)if(o!==w)o.phase='rest',o.timer=1e9;
      w.direction=lat(w.path[0].lip)>0?0:1;
      const from=w.path[w.direction],to=w.path[1-w.direction];
      Object.assign(w,{x:from.lip.x,z:from.lip.z,phase:'crossing',v:0,evasion:null});
      const line=(along(from.lip)+along(to.lip))/2,stopAt=line-CAR.halfLength-stopShort;
      const start=decel>0?stopAt-144/(2*decel)-12:line-CAR.halfLength-12*lat(from.lip)/w.pace;
      const car={x:lane.x+fx*start,z:lane.z+fz*start,heading:lane.heading,speed:12};
      let braking=false,evaded=false;
      for(let tick=0;tick<60*8;tick++){
        const left=stopAt-along(car);
        if(decel>0&&car.speed>0&&(braking||car.speed*car.speed/(2*decel)>=left)){braking=true;car.speed=Math.max(0,car.speed-Math.min(decel*1.3,car.speed*car.speed/(2*Math.max(.01,left)))*DT);}
        car.x+=fx*car.speed*DT;car.z+=fz*car.speed*DT;
        service.step(car,[],tick);
        if(w.evasion)evaded=true;
      }
      assert.equal(evaded,want,`${site.node}: ${decel?'yielding':'not braking'}`);
    }
  }
});
