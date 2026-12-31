import {trimJunctionCurbs} from '../embarcadero/curbs.mjs';
// node --test waterfront/promenade/promenade.spec-node.mjs
// The crowd on the real SF data: where people stand, that they keep to it, that they get out of
// the cab's way and wait for it at a crossing, the fare's passenger, and determinism.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {registerHooks} from 'node:module';
import {prepareWorld} from '../world.mjs';
import {CURB_BASE_LIFT,makeCurbs} from '../curbs.mjs';
import {pointInPolygon} from '../south-waterfront/plan.mjs';
import {riderFileFor} from '../occupants/index.js';
import {FERRY} from '../south-waterfront/sites.mjs';
import {spawnCab,advanceCab,tourInput,startFare,updateFare,DT} from '../journey.mjs';
import {propsFromStreetDetail,propsNear} from '../../src/sim/props.ts';
import {boxDistance} from '../../src/sim/dodge.ts';
import {CAR,makeCar} from '../../src/sim/car.ts';
import {meshGroundHeight} from '../../src/sim/world.ts';
import {createCrowd,stepCrowd,crowdDigest,noticeHorn,localHail,resetPassenger,visiblePeople,fallFloor,PROFILE} from './crowd.mjs';
import {BOARD,ALIGHT} from '../boarding/script.mjs';
import {doorMove} from '../boarding/door-move.mjs';

// The taxi's rear door (assets/cab/cab-cross-open-web.glb).
const MOVE=doorMove({hinge:[.945,.27,.34],openAngle:1.1868,length:.857,beltY:1.06,thickness:.21},[.43,.483,.72]);
import {curbsideDoorPoint} from '../passenger-door.mjs';
import {BIKE_LANE} from '../street-repairs/sites.mjs';
import {framePoint,frameProject,makeSurface,solidAt,STRIP_BAND,ROAD_TOP} from './places.mjs';

const read=f=>fs.readFileSync(new URL('../../public/tiles/sf/'+f,import.meta.url));
const json=f=>JSON.parse(read(f));
const {world,route,roads}=prepareWorld(read('world.colliders.bin'),json('roads.json'),json('boundary.json'));
world.props=propsFromStreetDetail({furniture:json('street-furniture.json'),trees:json('street-trees.json'),signs:json('street-signs.json')});
const curbs=trimJunctionCurbs(makeCurbs(route,roads,world),{roads,world});
const still=(s)=>({...spawnCab(world,route,s),speed:0});
const clearOf=(car,p)=>boxDistance(p.x,p.z,car.x,car.z,Math.sin(car.heading),-Math.cos(car.heading),CAR.halfLength,CAR.halfWidth);
const neutral={throttle:0,steer:0,brake:1,actions:0};

function onSurface(state,w){
  const track=state.tracks[w.track];
  if(w.dodge||w.mode==='cross')return true;
  if(track.kind==='strip')return curbs.contact(w.x,w.z)>.1;
  return !solidAt(world,w.x,w.z,.25)&&curbs.contact(w.x,w.z)===0;
}
function inProp(w){
  return propsNear(world,w.x,w.z,1.2).some(p=>Math.hypot(p.x-w.x,p.z-w.z)<p.r+.12);
}

test('Ferry walkers follow the south basin paving across the zero wheel-contact threshold',()=>{
  const basin=FERRY.decks.find(d=>d.id==='ferry-south-basin');
  const deckHeight=(x,z)=>pointInPolygon(x,z,basin.polygon)?3.28:null;
  const contact=(x,z)=>Math.max(curbs.contact(x,z),(deckHeight(x,z)??0)-meshGroundHeight(world,x,z)-CURB_BASE_LIFT);
  const {surface}=createCrowd(route,world,{...curbs,contact},{deckHeight});
  // Two walkers on the shallow edge, then the same slab above much lower ground.
  for(const [x,z,raised] of [[70.195,114.603,false],[71.06,105.507,false],[78.389,113.301,true]]){
    assert.equal(deckHeight(x,z),3.28);
    assert.equal(contact(x,z)>0,raised);
    assert.ok(Math.abs(surface(x,z)-3.28)<1e-6);
  }
});

test('low decks only fill the gap above bare ground, leaving other pedestrian supports intact',()=>{
  const x=70.195,z=114.603,g=meshGroundHeight(world,x,z);
  const floor=(deck,base=0,contact=0,stone=null,apron=null)=>
    makeSurface(world,{contact:()=>contact},()=>stone,()=>apron,()=>deck)(x,z,base);
  assert.equal(floor(null),g);
  assert.equal(floor(g-.1),g);
  assert.equal(floor(g+.1,.2),g+.2);
  assert.equal(floor(g+CURB_BASE_LIFT),g+CURB_BASE_LIFT);
  assert.equal(floor(g+3),g);
  assert.equal(floor(g+.1,0,.16,g+.4),g+.4);
  assert.equal(floor(g+.1,0,0,null,g+.12),g+.12);
});

test('people start on the raised strip or the Ferry plaza, clear of street props',()=>{
  const state=createCrowd(route,world,curbs);
  assert(state.people.length>=150,'a lived-in head count');
  const areas=new Set(state.people.map(w=>state.tracks[w.track].area));
  assert.deepEqual([...areas].sort(),['bay','crissy','ferry','fort','gate','marina','mason','north-piers','piers','wharf']);
  for(const w of state.people){
    assert(onSurface(state,w),`person ${w.id} off its surface`);
    assert(!solidAt(world,w.x,w.z,.25),`person ${w.id} inside a building or the bay`);
    assert(!inProp(w),`person ${w.id} inside a street prop`);
    if(!w.face)assert(!state.tents.some(t=>Math.hypot(t.x-w.x,t.z-w.z)<1.75),`person ${w.id} starts inside a market stall`);
  }
  // The first 600 m from the Ferry Building is the busiest stretch.
  const ferry=state.people.filter(w=>state.tracks[w.track].area==='ferry'&&w.s<640).length;
  assert(ferry>=70,'Ferry stretch population '+ferry);
  assert(state.tents.length>=8&&state.tents.length<=16,'a modest market row: '+state.tents.length);
});

test('two minutes of ordinary walking keeps everyone on the sidewalk and out of props, out of step',()=>{
  const state=createCrowd(route,world,curbs),car=still(24);
  const start=state.people.map(w=>({x:w.x,z:w.z})),modes=new Set();let samples=0,touching=0;
  for(let t=0;t<60*120;t++){
    stepCrowd(state,car,null);
    if(t%30)continue;
    for(const w of state.people)modes.add(w.mode);
    // Personal space: walkers on their own feet do not walk into each other.
    const moving=state.people.filter(w=>Math.hypot(w.x-car.x,w.z-car.z)<230&&w.mode!=='stand');
    samples++;
    for(let i=0;i<moving.length;i++)for(let j=i+1;j<moving.length;j++)if(Math.hypot(moving[i].x-moving[j].x,moving[i].z-moving[j].z)<.4)touching++;
    for(const w of state.people){
      if(Math.hypot(w.x-car.x,w.z-car.z)>230)continue;
      assert(onSurface(state,w),`tick ${t}: person ${w.id} (${w.mode}) left its surface`);
      assert(!inProp(w),`tick ${t}: person ${w.id} walked into a prop`);
      if(!w.face&&!w.dodge)assert(!state.tents.some(t=>Math.hypot(t.x-w.x,t.z-w.z)<1.45),`tick ${t}: person ${w.id} walked into a market stall`);
      if(state.tracks[w.track].kind==='strip'&&w.mode==='walk')assert(w.u>STRIP_BAND[0]-.2&&w.u<STRIP_BAND[1]+.2,`person ${w.id} off the strip band: ${w.u}`);
    }
  }
  const near=state.people.filter(w=>Math.hypot(w.x-car.x,w.z-car.z)<230);
  const moved=near.filter(w=>{const s=start[w.id];return Math.hypot(w.x-s.x,w.z-s.z)>20;}).length;
  assert(moved>near.length*.5,'people go somewhere: '+moved+'/'+near.length);
  const speeds=near.filter(w=>!w.jog&&w.mode!=='stand').map(w=>w.pref),mean=speeds.reduce((a,b)=>a+b,0)/speeds.length;
  const sd=Math.sqrt(speeds.reduce((a,b)=>a+(b-mean)**2,0)/speeds.length);
  assert(sd>.08,'walking paces vary (sd '+sd.toFixed(3)+')');
  assert(touching<samples*.08,'people keep their distance ('+touching+' close passes in '+samples+' samples)');
  assert(['walk','stand','pause'].every(m=>modes.has(m)),'some pause, some stand, some walk: '+[...modes]);
});

test('friends at the Ferry Building face each other, take turns and leave on foot',()=>{
  const state=createCrowd(route,world,curbs),car=still(24);
  const a=state.people.find(w=>w.mode==='talk'&&w.s<70),b=state.people[a.friend];
  assert.equal(b.friend,a.id);
  assert.ok(Math.hypot(a.x-b.x,a.z-b.z)>1);
  const speakers=new Set();
  for(let t=0;t<60*50;t++){
    stepCrowd(state,car);
    if(a.mode==='talk'&&b.mode==='talk'){
      assert.notEqual(a.chat,b.chat);
      speakers.add(a.chat?a.id:b.id);
      assert.ok(Math.sin(a.heading)*(b.x-a.x)-Math.cos(a.heading)*(b.z-a.z)>1);
    }
  }
  assert.equal(speakers.size,2);assert.notEqual(a.mode,'talk');assert.notEqual(b.mode,'talk');
});

test('Ferry friends plant their feet to turn, then match each step to actual ground travel',()=>{
  const state=createCrowd(route,world,curbs),car=still(24);
  const a=state.people.find(w=>w.mode==='talk'&&w.s<70),b=state.people[a.friend];
  const pair=[a,b],starts=pair.map(w=>[w.x,w.z]);
  const separation=()=>Math.hypot(a.x-b.x,a.z-b.z);
  // Reach the normal dialogue exit without replaying its initial 41 seconds.
  for(const w of pair)w.timer=DT;
  let turningSamples=0,walkingSamples=0;
  for(let tick=0;tick<6*60;tick++){
    const previous=pair.map(w=>[w.x,w.z,w.heading]);
    stepCrowd(state,car);
    for(let i=0;i<pair.length;i++){
      const w=pair[i],[px,pz,heading]=previous[i];
      const travel=Math.hypot(w.x-px,w.z-pz)/DT;
      const turn=Math.abs(Math.atan2(Math.sin(w.heading-heading),Math.cos(w.heading-heading)));
      assert.ok(turn<=3.8*DT+1e-8,'a conversational exit never snaps the body around');
      if(w.mode==='depart'){
        assert.equal(travel,0,'feet remain planted during the pivot');
        turningSamples++;
      }else if(w.mode==='walk'){
        assert.ok(Math.abs((w.groundSpeed??w.v)-travel)<1e-6,'near and far gaits use actual ground speed');
        if(travel>.2)walkingSamples++;
      }
    }
    assert.ok(separation()>.55,'the pair keeps a body width clear');
  }
  assert.ok(turningSamples>10&&walkingSamples>200);
  for(let i=0;i<pair.length;i++)assert.ok(Math.hypot(pair[i].x-starts[i][0],pair[i].z-starts[i][1])>3);
});

test('a nearby horn draws a glance from a stopped pedestrian and a held horn does not restart it',()=>{
  const state=createCrowd(route,world,curbs),friend=state.people.find(w=>w.mode==='talk'&&w.id%4!==1&&w.s<70);
  const car=still(friend.s);
  friend.heading=car.heading;
  const original=friend.heading;
  noticeHorn(state,car);
  assert.ok(friend.attention);
  const firstEnd=friend.attention.end;
  for(let i=0;i<65;i++)stepCrowd(state,car);
  assert.ok(Math.abs(friend.heading-original)>.3);
  noticeHorn(state,car);assert.equal(friend.attention.end,firstEnd);
  for(let i=0;i<130;i++)stepCrowd(state,car);
  assert.equal(friend.attention,null);
});

test('the new districts keep people clear of walls and water while they walk',()=>{
  const state=createCrowd(route,world,curbs);
  for(const s of [1020,1900,2740,3120,3600,4080,4540,6060,6955]){
    const car=still(s);let moved=false;
    for(let t=0;t<60*20;t++){
      stepCrowd(state,car);
      if(t%30)continue;
      for(const w of state.people){
        if(Math.hypot(car.x-w.x,car.z-w.z)>105)continue;
        assert.equal(solidAt(world,w.x,w.z,.22),false,'pedestrian '+w.id+' at '+s);
        if(w.v>.5)moved=true;
      }
    }
    assert.ok(moved,'moving pedestrians near route metre '+s);
  }
});

/** A cab along the Ferry Building's sidewalk for nine seconds, `aside` metres off its line. */
function sidewalkDrive(speed=9,aside=0){
  const state=createCrowd(route,world,curbs);
  const track=state.tracks.find(t=>t.area==='ferry'&&t.kind==='strip');
  // Clear the path a little so the test is about the cab, then aim it down the strip at people.
  const ahead=state.people.filter(w=>w.track===track.id&&w.s>470&&w.s<600);
  assert(ahead.length>=4,'people on the strip ahead');
  // Start where nobody is within 18 m, so the cab is seen coming rather than appearing beside someone.
  let s0=450;
  while(state.people.some(w=>{const q=framePoint(track.frame,s0,1.2,{});return Math.hypot(w.x-q.x,w.z-q.z)<18;}))s0-=2;
  const p=framePoint(track.frame,s0,1.2,{});
  let car=makeCar(p.x,p.z,Math.atan2(p.tx,-p.tz),meshGroundHeight(world,p.x,p.z));car={...car,speed};
  const lane=route.street(s0).width/2+1.2;
  let minClear=Infinity;
  for(let t=0;t<60*9;t++){
    const pos=route.nearest(car.x,car.z),input=tourInput(route,car,pos,null,9,lane+aside);
    car=advanceCab(world,car,input);
    stepCrowd(state,car,null);
    for(const w of state.people)if(Math.abs(w.x-car.x)<6&&Math.abs(w.z-car.z)<6)minClear=Math.min(minClear,clearOf(car,w));
  }
  return {state,ahead,minClear};
}

test('a cab driven along the sidewalk: people get out of its way on their feet and are never touched',()=>{
  const {state,ahead,minClear}=sidewalkDrive();
  assert(state.stats.dodges>=ahead.length-1,'people dodged: '+state.stats.dodges);
  assert(minClear>0,'nobody inside the cab (closest '+minClear.toFixed(2)+' m)');
  assert(state.stats.overrides===0,'the dodge, not the last-resort shove, does the work: '+state.stats.overrides);
  for(const w of state.people)if(!w.dodge)assert(!solidAt(world,w.x,w.z,.2),`person ${w.id} dodged into a building or the bay`);
});

test('nobody who runs clear of a cab turns back across its path, on whatever line it comes',()=>{
  for(const [speed,aside] of [[9,.04],[9.02,-.02],[9.1,-.04],[9.3,.08],[9.5,-.12],[9.7,.12],[9.9,0],[10,.16]]){
    const {state,minClear}=sidewalkDrive(speed,aside);
    assert.equal(state.stats.overrides,0,`${speed} m/s, ${aside} m aside: shoved out of the way ${state.stats.overrides} times`);
    assert(minClear>.75,`${speed} m/s, ${aside} m aside: ${minClear.toFixed(2)} m from the cab`);
  }
});

/** A walker 2.5 m before the longest crossing on any strip: a real junction mouth (Beach St at Fisherman's Wharf). */
function walkerAtMouth(state){
  let best=null;
  for(const tr of state.tracks.filter(t=>t.area==='wharf'&&t.kind==='strip'))for(let i=1;i<tr.runs.length;i++){
    const a=framePoint(tr.frame,tr.runs[i-1][1],1.2,{}),b=framePoint(tr.frame,tr.runs[i][0],1.2,{}),len=Math.hypot(a.x-b.x,a.z-b.z);
    if(tr.runs[i][0]-tr.runs[i-1][1]<=20&&(!best||len>best.len))best={track:tr,g0:tr.runs[i-1][1],g1:tr.runs[i][0],len};
  }
  const {track,g0,g1}=best;
  assert(best.len>10,'a real junction mouth ('+best.len.toFixed(1)+' m)');
  const w=state.people.find(x=>x.track===track.id)??state.people[0];
  Object.assign(w,{track:track.id,run:track.runs.findIndex(r=>r[1]===g0),s:g0-2.5,u:1.2,uPref:1.2,uLine:1.2,dir:1,v:1.3,pref:1.3,mode:'walk',dodge:null,leader:-1,jog:false,nextPause:1e9});
  const at=framePoint(track.frame,w.s,w.u,{});w.x=at.x;w.z=at.z;
  return {w,mouth:framePoint(track.frame,(g0+g1)/2,1.2,{})};
}

test('at a junction mouth people wait while the cab is on the crossing, then cross once it leaves',()=>{
  const state=createCrowd(route,world,curbs,{density:.0001});
  const {w,mouth}=walkerAtMouth(state);
  let car={...makeCar(mouth.x,mouth.z,Math.atan2(mouth.tx,-mouth.tz),meshGroundHeight(world,mouth.x,mouth.z)),speed:0};
  let waited=0,crossedEarly=false;
  for(let t=0;t<60*8;t++){stepCrowd(state,car,null);if(w.mode==='wait')waited++;if(w.mode==='cross')crossedEarly=true;}
  assert(waited>60*4,'waited at the curb ('+waited+' ticks)');
  assert(!crossedEarly,'did not step out across the cab');
  let crossed=false,gapAtStart=Infinity;
  for(let t=0;t<60*20&&!crossed;t++){
    car=advanceCab(world,car,{throttle:.5,steer:0,brake:0,actions:0});
    stepCrowd(state,car,null);
    if(w.mode==='cross'){crossed=true;gapAtStart=clearOf(car,w);}
  }
  assert(crossed,'crossed once the cab left');
  assert(gapAtStart>4,'with the cab well clear ('+gapAtStart.toFixed(1)+' m)');
});

test('in a race nobody steps off the curb at a junction mouth, and after it people cross again',()=>{
  const state=createCrowd(route,world,curbs,{density:.0001});
  const {w,mouth}=walkerAtMouth(state);
  // (the cab stands 30 m short of the mouth: near enough for the crowd to move, clear of the crossing)
  const x=mouth.x-30*mouth.tx,z=mouth.z-30*mouth.tz,car={...makeCar(x,z,Math.atan2(mouth.tx,-mouth.tz),meshGroundHeight(world,x,z)),speed:0};
  state.closed=true;
  let waited=0;
  for(let t=0;t<60*20;t++){stepCrowd(state,car,null);if(w.mode==='wait')waited++;assert.notEqual(w.mode,'cross');}
  assert(waited>60*15,'waited at the curb ('+waited+' ticks)');
  state.closed=false;
  let crossed=false;
  for(let t=0;t<60*5&&!crossed;t++){stepCrowd(state,car,null);crossed=w.mode==='cross';}
  assert(crossed,'crossed when the race was over');
});

test('in a race people jump out of the way along the sidewalk, not onto the road',()=>{
  // (a cab half on the sidewalk comes at a person who stands between its path and the curb: the road is the nearer way out)
  const run=(closed)=>{
    const state=createCrowd(route,world,curbs,{density:.0001});
    const track=state.tracks.find(t=>t.area==='ferry'&&t.kind==='strip');
    const w=state.people.find(x=>x.track===track.id)??state.people[0],s=500;
    Object.assign(w,{track:track.id,run:track.runs.findIndex(r=>s>=r[0]&&s<=r[1]),s,u:.4,uPref:.4,uLine:.4,dir:1,v:0,mode:'stand',dodge:null,leader:-1,mate:-1,jog:false});
    assert(w.run>=0,'on the sidewalk');
    const at=framePoint(track.frame,s,w.u,{});w.x=at.x;w.z=at.z;
    const from=framePoint(track.frame,s-26,1.3,{});
    let car={...makeCar(from.x,from.z,Math.atan2(from.tx,-from.tz),meshGroundHeight(world,from.x,from.z)),speed:12},least=Infinity,near=Infinity;
    state.closed=closed;
    for(let t=0;t<60*4;t++){
      car=advanceCab(world,car,{throttle:.4,steer:0,brake:0,actions:0});
      stepCrowd(state,car,null);
      least=Math.min(least,frameProject(track.frame,w.x,w.z,w.s,14).u);near=Math.min(near,clearOf(car,w));
    }
    return {least,near,dodges:w.dodges??0};
  };
  const open=run(false),race=run(true);
  assert(open.dodges>0&&race.dodges>0,'gets out of the way in both');
  assert(open.least<-.5,'with no race the road is the nearer way out ('+open.least.toFixed(1)+' m)');
  assert(race.least>-.1,'in a race the sidewalk is ('+race.least.toFixed(1)+' m)');
  assert(race.near>0,'and nobody is touched ('+race.near.toFixed(2)+' m)');
});

test('the fare passenger waits at the curb, boards the stopped cab and alights at the drop',()=>{
  const state=createCrowd(route,world,curbs,{density:.0001});
  let fare=startFare(route,24),car=still(24);
  stepCrowd(state,car,fare);
  const p=state.passenger;
  assert.equal(p.state,'waiting');
  assert(curbs.contact(p.x,p.z)>.1,'waits on the raised strip');
  // Pull up at the pickup and hold, as updateFare wants.
  const at=fare.pickup;car={...makeCar(at.x,at.z,at.heading,meshGroundHeight(world,at.x,at.z)),speed:0};
  const seen=new Set();
  let boardingSeconds=0, exitSeconds=0;
  for(let t=0;t<60*16;t++){
    if(p.state==='boarding') boardingSeconds+=DT;
    if(p.state==='boarded')fare={...fare,phase:'drop'};
    stepCrowd(state,car,fare);seen.add(p.state);
    assert(clearOf(car,p)>-.05||!p.visible,'walks to the door, not through the cab');
  }
  assert(seen.has('approaching'),'walks to the cab');
  assert.equal(p.state,'boarded');assert.equal(p.visible,false);
  // Drive off, arrive, stop: they get out on the curb side and walk off along the sidewalk.
  const drop=fare.drop;car={...makeCar(drop.x,drop.z,drop.heading,meshGroundHeight(world,drop.x,drop.z)),speed:0};
  fare={...fare,phase:'complete'};
  for(let t=0;t<60*16;t++){
    if(p.state==='exiting') exitSeconds+=DT;
    stepCrowd(state,car,fare);seen.add(p.state);
  }
  assert(Math.abs(boardingSeconds-BOARD.duration/BOARD.playbackRate)<DT*2, 'boarding time '+boardingSeconds);
  assert(Math.abs(exitSeconds-ALIGHT.duration/ALIGHT.playbackRate)<DT*2, 'alighting time '+exitSeconds);
  assert(seen.has('exiting'),'climbs out before walking away');
  assert(seen.has('alighting'),'gets out');
  assert(p.visible&&(p.state==='walking-off'||p.state==='gone'),'then walks away: '+p.state);
  assert(curbs.contact(p.x,p.z)>.1||p.state==='gone','back on the sidewalk');
});

test('a rider walks around the cars parked between the cab and the sidewalk, both ways',()=>{
  const dimensions={halfLength:2.15,halfWidth:.9};
  // A parked row at the curb and the cab beside it (its middle 3.8 m from the curb: fare-kerb.mjs).
  const beside=(place)=>{
    const s=Math.sin(place.heading),c=Math.cos(place.heading);
    const row=[-5.6,0,5.6].map(a=>({state:{...makeCar(place.x+s*a,place.z-c*a,place.heading,0),y:meshGroundHeight(world,place.x,place.z)},model:{dimensions}}));
    const x=place.x-c*2.65,z=place.z-s*2.65;
    return {row,car:{...makeCar(x,z,place.heading,meshGroundHeight(world,x,z)),speed:0}};
  };
  const parked=[], state=createCrowd(route,world,curbs,{density:.0001,doorMove:MOVE,standing:()=>parked.map((v,key)=>({body:{key,x:v.state.x,z:v.state.z,box:{heading:v.state.heading,hl:dimensions.halfLength,hw:dimensions.halfWidth}}}))});
  let fare=startFare(route,24);
  const pick=beside(fare.pickup), drop=beside(fare.drop);
  parked.push(...pick.row,...drop.row);
  let car={...pick.car};
  // (the booked stop is the place beside the row)
  fare={...fare,pickup:{...fare.pickup,x:car.x,z:car.z}};
  const gap=()=>Math.min(...parked.map(v=>boxDistance(p.x,p.z,v.state.x,v.state.z,Math.sin(v.state.heading),-Math.cos(v.state.heading),dimensions.halfLength,dimensions.halfWidth)));
  stepCrowd(state,car,fare);
  const p=state.passenger;
  let least=Infinity;
  for(let t=0;t<60*25&&p.state!=='boarded';t++){stepCrowd(state,car,fare);if(p.state==='approaching')least=Math.min(least,gap());}
  assert.equal(p.state,'boarded');
  assert(least>.2,'to the cab: '+least);
  car={...drop.car};fare={...fare,phase:'complete',drop:{...fare.drop,x:car.x,z:car.z}};
  least=Infinity;let away=false;
  for(let t=0;t<60*25&&!away;t++){stepCrowd(state,car,fare);if(p.state==='alighting')least=Math.min(least,gap());away=p.state==='walking-off';}
  assert(away,'reaches the sidewalk');
  assert(least>.2,'from the cab: '+least);
  assert(curbs.contact(p.x,p.z)>.1,'on the sidewalk');
});

test('a rider who comes from far walks around a car that stands half way',()=>{
  const hl=2.15,hw=.9,boxes=[];
  const state=createCrowd(route,world,curbs,{density:.0001,doorMove:MOVE,standing:(at)=>boxes.filter(b=>Math.hypot(b.x-at.x,b.z-at.z)<11).map(b=>({body:{key:'far',x:b.x,z:b.z,box:b}}))});
  let fare=startFare(route,24);
  const h=fare.pickup.heading,s=Math.sin(h),c=Math.cos(h);
  const x=fare.pickup.x-c*2.65+s*26,z=fare.pickup.z-s*2.65-c*26, car={...makeCar(x,z,h,meshGroundHeight(world,x,z)),speed:0};
  fare={...fare,pickup:{...fare.pickup,x,z}};
  stepCrowd(state,car,fare);
  const p=state.passenger, far=Math.hypot(p.x-x,p.z-z);
  assert(far>22,'far enough: '+far);
  // (across the straight way to the cab, out of sight of a look around the cab alone)
  boxes.push({x:x+(p.x-x)*.65,z:z+(p.z-z)*.65,heading:h,hl,hw});
  let least=Infinity;
  for(let t=0;t<60*60&&p.state!=='boarded';t++){stepCrowd(state,car,fare);if(p.state==='approaching')least=Math.min(least,boxDistance(p.x,p.z,boxes[0].x,boxes[0].z,s,-c,hl,hw));}
  assert.equal(p.state,'boarded');
  assert(least>.2&&least<3,'beside it, not through it: '+least);
});

test('the crowd is deterministic for the same cab inputs',()=>{
  const run=()=>{
    const state=createCrowd(route,world,curbs);let car=spawnCab(world,route,24);
    for(let t=0;t<60*30;t++){const pos=route.nearest(car.x,car.z);car=advanceCab(world,car,tourInput(route,car,pos,null,12));stepCrowd(state,car,null);}
    return crowdDigest(state);
  };
  assert.equal(run(),run());
});

test('a street hail keeps one resident and waits for a real stop at the rear door',()=>{
  const state=createCrowd(route,world,curbs), cab=still(638.27);
  const hail=localHail(state,cab,()=>true);
  assert(hail);
  const fare=startFare(route,638.27,()=>true,hail,true);
  const source=state.people[hail.id], origin=[source.x,source.z];
  stepCrowd(state,cab,fare);
  const p=state.passenger;
  assert.equal(p.id,source.id);
  assert.equal(visiblePeople(state,p.x,p.z,30).filter(w=>w.id===p.id).length,1);
  const stop={...cab,...hail.stop,speed:1.8};
  // Even when the front door is beside them, a cab rolling at 4 mph is not a pickup.
  const curb=[p.x,p.z];
  for(let n=0;n<65;n++)stepCrowd(state,stop,fare);
  assert.deepEqual([p.x,p.z],curb);
  assert(Math.hypot(p.x-origin[0],p.z-origin[1])<.1);
  const heading=hail.stop.heading;
  const stopped={...stop,x:stop.x+Math.sin(heading)*5,z:stop.z-Math.cos(heading)*5,speed:0};
  let journey=fare;
  for(let n=0;n<1200&&journey.phase==='pickup';n++){
    stepCrowd(state,stopped,journey);
    const aboard=p.state==='boarded';
    journey=updateFare(journey,stopped,DT,false,aboard,aboard);
  }
  assert.equal(journey.phase,'drop');
  assert.equal(p.id,source.id);
  assert.equal(visiblePeople(state,stopped.x,stopped.z,30).filter(w=>w.id===p.id).length,0);
  resetPassenger(state);
  assert.equal(source.onFare,false);
});

test('a rider follows the door of a car that rolls on a little, and gets in on streets of every direction',()=>{
  const state=createCrowd(route,world,curbs,{doorMove:MOVE,riderReady:()=>true,density:.05});
  // (these curbs point west-northwest, south and west: a rider left at the door's old place faces north for good)
  for(const at of [1800,2700,3600])for(const roll of [0,.4,1.2]){
    const fare={...startFare(route,at),tripId:'roll-'+at+'-'+roll}, c=fare.pickup;
    const sin=Math.sin(c.heading), cos=Math.cos(c.heading);
    const cab=makeCar(c.x-roll*sin,c.z+roll*cos,c.heading,meshGroundHeight(world,c.x,c.z));
    let rolled=0, walking=false, rider=null;
    for(let t=0;t<60*20;t++){
      stepCrowd(state,cab,fare);
      rider=state.passenger;walking||=rider.state==='approaching';
      if(walking&&rolled<roll-1e-9){
        const d=Math.min(.8/60,roll-rolled);rolled+=d;
        cab.x+=d*sin;cab.z-=d*cos;cab.speed=rolled<roll-1e-9?.8:0;
      }
      if(rider.state==='boarding'&&rider.boardT===0){
        const door=curbsideDoorPoint(cab,MOVE.stance);
        assert(Math.hypot(rider.x-door.x,rider.z-door.z)<.2,'gets in at the door, not beside it: route metre '+at+', rolled '+roll);
      }
      if(rider.state==='boarded')break;
    }
    assert.equal(rider.state,'boarded','route metre '+at+', the car rolled '+roll+' m');
  }
});

test('a delayed convertible rider waits visibly for its skin, then gets in by the door, even on consecutive trips with identical route metres',()=>{
  let ready=false;
  const state=createCrowd(route,world,curbs,{doorMove:MOVE,riderReady:()=>ready});
  const fare={...startFare(route,24),tripId:'one'};
  const curb=fare.pickup;
  const cab=makeCar(curb.x,curb.z,curb.heading,meshGroundHeight(world,curb.x,curb.z));
  const rail=curbsideDoorPoint(cab,MOVE.stance);
  let shortenedStride=false, previousHeading;
  for(let t=0;t<600;t++){
    stepCrowd(state,cab,fare);
    const p=state.passenger;
    if(p.state!=='approaching')continue;
    if(previousHeading!==undefined){
      const d=p.heading-previousHeading;
      assert(Math.abs(Math.atan2(Math.sin(d),Math.cos(d)))<.08,'the walking rider spun abruptly toward the door');
    }
    previousHeading=p.heading;
    if(Math.hypot(p.x-rail.x,p.z-rail.z)<.25 && p.v>.1 && p.v<.8)shortenedStride=true;
  }
  assert(shortenedStride,'the approaching rider should slow before the handle');
  const rider=state.passenger;
  const facing=rider.heading-cab.heading-MOVE.heading;
  assert(Math.abs(Math.atan2(Math.sin(facing),Math.cos(facing)))<=.3,'walker reached handoff facing away from the door');
  assert.equal(rider.state,'approaching');assert.equal(rider.visible,true);
  assert.equal(rider.boardT,undefined);
  ready=true;stepCrowd(state,cab,fare);
  assert.equal(rider.state,'boarding');assert.equal(rider.boardT,0);
  for(let t=0;t<Math.ceil(MOVE.enter.duration*1.4*60);t++)stepCrowd(state,cab,fare); // (doorPace: slower where the body moves fast)
  assert.equal(rider.state,'boarded');
  stepCrowd(state,cab,{...fare,tripId:'two'});
  assert.notEqual(state.passenger,rider);assert.equal(state.passenger.visible,true);
});

test('the fare steps down a curb over a few frames, not in one',()=>{
  // (a stone stands 20 cm over the road here, as it does in the drawn city)
  const pickup=startFare(route,24).pickup,curbTop=(x,z)=>meshGroundHeight(world,x,z)+((x-pickup.x)*Math.cos(pickup.heading)+(z-pickup.z)*Math.sin(pickup.heading)>1.9?.35:.15);
  const state=createCrowd(route,world,curbs,{density:.0001,doorMove:MOVE,lively:true,curbTop});
  const fare={...startFare(route,24),tripId:'step'},at=fare.pickup,cab=makeCar(at.x,at.z,at.heading,meshGroundHeight(world,at.x,at.z));
  let last,drop=0,least=Infinity,most=-Infinity;
  for(let t=0;t<900&&state.passenger?.state!=='boarding';t++){
    stepCrowd(state,cab,fare);
    const p=state.passenger;
    if(p.y===undefined)break; // (in the car's own hands now)
    if(last!==undefined)drop=Math.max(drop,Math.abs(p.y-last));
    last=p.y;least=Math.min(least,p.y);most=Math.max(most,p.y);
  }
  assert.equal(state.passenger.state,'boarding');
  assert.ok(most-least>.08,'the way to the cab has a curb in it');
  assert.ok(drop<=1.2*DT+1e-9,`${(drop*100).toFixed(1)} cm in one tick`);
});

test('the fare stands on the drawn road beside the car, not in it',()=>{
  // The tires roll CURB_BASE_LIFT over the collider ground; the green bike lane is drawn liftGreen over it.
  const state=createCrowd(route,world,curbs,{density:.0001,doorMove:MOVE,lively:true});
  const fare={...startFare(route,24),tripId:'shoes'},at=fare.pickup,cab=makeCar(at.x,at.z,at.heading,meshGroundHeight(world,at.x,at.z));
  for(let t=0;t<900&&state.passenger?.state!=='boarding';t++)stepCrowd(state,cab,fare);
  const p=state.passenger,over=state.surface(p.x,p.z,p.base)-meshGroundHeight(world,p.x,p.z);
  assert.equal(p.state,'boarding');assert.equal(curbs.contact(p.x,p.z),0,'off the curb');
  assert.ok(Math.abs(over-BIKE_LANE.liftGreen)<.02,`shoes ${((BIKE_LANE.liftGreen-over)*100).toFixed(1)} cm under the lane`);
});

test('the four-seat convertible leaves by its door once on an early exit off route',()=>{
  const state=createCrowd(route,world,curbs,{density:.0001,doorMove:MOVE});
  const fare={...startFare(route,24),tripId:'unpaid'};
  const car=still(24);
  stepCrowd(state,car,fare);
  const rider=state.passenger;
  Object.assign(rider,{state:'boarded',visible:false});
  Object.assign(fare,{phase:'complete',depleted:true});
  // Use real dry ground in the Richmond, far from the booked waterfront route.
  Object.assign(car,{x:-8559,z:2185,speed:8,grounded:true});
  for(let i=0;i<60;i++)stepCrowd(state,car,fare);
  assert.equal(rider.state,'boarded');
  car.speed=0;
  const origin=curbsideDoorPoint(car,MOVE.exit);
  let exitTicks=0,landings=0;
  for(let i=0;i<900;i++){
    const before=rider.state;stepCrowd(state,car,fare);
    if(rider.state==='exiting')exitTicks++;
    if(before==='exiting' && rider.state==='alighting'){
      landings++;
      assert.ok(Math.hypot(rider.x-origin.x,rider.z-origin.z)<.01);
    }
  }
  assert.ok(exitTicks*DT>MOVE.leave.duration&&exitTicks*DT<MOVE.leave.duration*1.4);
  assert.equal(landings,1);
  assert.equal(rider.state,'gone');
  assert.ok(Math.hypot(rider.x-origin.x,rider.z-origin.z)<6);
});

test('Ferry Plaza sellers work behind their tables and trade gestures with the shopper at each stall', () => {
  for (const density of [1, .62]) {
    const state = createCrowd(route, world, curbs, { density });
    const vendors = state.people.filter(w => w.role === 'market vendor');
    assert.equal(vendors.length, state.tents.length);
    const speakers = new Set();
    const car = still(180);
    for (let t = 0; t < 540; t++) {
      stepCrowd(state, car);
      for (const vendor of vendors) {
        const buyer = state.people[vendor.customer];
        assert.ok(!(vendor.chat && buyer.chat));
        if (vendor.chat) speakers.add(vendor.id);
        if (buyer.chat) speakers.add(buyer.id);
      }
    }
    for (const vendor of vendors) {
      const tent = state.tents.find(t => t.customer === vendor.customer);
      for (const shopper of state.people.filter(w => w.face?.x === tent.x && w.face.z === tent.z)) {
        assert.notEqual(riderFileFor(shopper.id), riderFileFor(vendor.id));
      }
      const buyer = state.people[vendor.customer];
      assert.ok(Math.hypot(vendor.x-tent.x, vendor.z-tent.z) < .25);
      assert.ok(buyer.u < tent.u - 1.75 && vendor.u > tent.u);
      assert.ok(speakers.has(buyer.id) && speakers.has(vendor.id));
      assert.ok(Math.sin(vendor.heading)*(buyer.x-vendor.x)-Math.cos(vendor.heading)*(buyer.z-vendor.z)>1.7);
    }
  }
});

test('who is knocked over on a street lies on its asphalt: the road graph reaches the people through the steps in which they are made (#835)',async()=>{
  // (index.js brings the people's view with it, whose models are addresses in the build)
  registerHooks({load:(url,context,next)=>/\.(glb|webp|png|jpg)(\?|$)/.test(url)?{format:'module',shortCircuit:true,source:'export default '+JSON.stringify(url)}:next(url,context)});
  const {promenadeCrowdSteps}=await import('./index.js'),{runSteps}=await import('../air-perf/steps.mjs'),{createDrivingSurface}=await import('../landscape/driving-surface.mjs');
  const {onRoad}=createDrivingSurface(roads,{grass:[]}),state=runSteps(promenadeCrowdSteps({route,world,curbs,onRoad}));
  const {x,z}=spawnCab(world,route,300);
  assert.ok(onRoad(x,z),'the middle of the drive is a street');
  assert.equal(fallFloor(state,x,z),state.surface(x,z,ROAD_TOP));
  assert.ok(ROAD_TOP>0&&fallFloor(state,x,z)>=state.surface(x,z,0));
  // (and the game hands it over)
  assert.match(fs.readFileSync(new URL('../main.js',import.meta.url),'utf8'),/const crowdParts = \{[^}]*?onRoad: surface\.onRoad,/s);
});
