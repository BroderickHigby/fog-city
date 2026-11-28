// Streetcar riders: geometry, cycle, door clearance, no duplicate bodies, out-of-sight spawns,
// the cab, and determinism, against the shipped SF data and the real streetcar service.
//   node --test waterfront/streetcar/riders/riders.spec-node.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {prepareWorld} from '../../world.mjs';
import {makeCurbs,CURB_WIDTH} from '../../curbs.mjs';
import {trimJunctionCurbs} from '../../embarcadero/curbs.mjs';
import {AREAS} from '../../promenade/places.mjs';
import {meshGroundHeight} from '../../../src/sim/world.ts';
import {LAYOUT,SPEC} from '../layout.mjs';
import {buildAlignment} from '../alignment.mjs';
import {initialState,stepStreetcars,carPose} from '../service.mjs';
import {DOORS} from '../model.js';
import {PLATFORMS,DOOR_TABLE,HIDE_INSET,ISLAND_TOP,stoneTop,wallD,insetOf} from './platforms.mjs';
import {createRiderModel,initialRiders,stepRiders,publishRiders,ridersDigest,hiddenFrom,ID_BASE,ID_SPAN,DT} from './riders.mjs';

const read=f=>fs.readFileSync(new URL('../../../public/tiles/sf/'+f,import.meta.url));
const file=n=>JSON.parse(read(n+'.json'));
const {route,world,roads}=prepareWorld(read('world.colliders.bin'),file('roads'),file('boundary'));
const ground=(x,z)=>meshGroundHeight(world,x,z);
const al=buildAlignment(roads,file('muni'),ground);
const curbs=trimJunctionCurbs(makeCurbs(route,roads,world),{roads,world});
const stone=stoneTop(curbs.segments);
const model=createRiderModel(al,{ground,stripTop:stone});
const HW=SPEC.car.width/2,HALF=SPEC.car.length/2;
const CAB_START=(()=>{const p=route.at?route.at(24,0):al.frameWorld(24,3.6);return {x:p.x,z:p.z,heading:p.heading??-.7,speed:0};})();

/** Run the service and the riders together; `each(people, cars, riders, tick)` sees every tick. */
function run(ticks,{cab=()=>CAB_START,viewer=null,each=()=>{}}={}){
  let cars=initialState(al),riders=initialRiders(model);
  each(publishRiders(model,riders,cars.cars),cars.cars,riders,0);
  for(let t=1;t<=ticks;t++){
    cars=stepStreetcars(al,cars,{});
    const c=cab(t);
    riders=stepRiders(model,riders,{cars:cars.cars,cab:c,viewer:viewer?viewer(t):c});
    each(publishRiders(model,riders,cars.cars),cars.cars,riders,t);
  }
  return {cars,riders};
}
function boxDistance(px,pz,pose){
  const s=Math.sin(pose.heading),c=Math.cos(pose.heading),dx=px-pose.x,dz=pz-pose.z;
  const f=Math.abs(dx*s-dz*c)-HALF,r=Math.abs(dx*c+dz*s)-HW;
  return f>0&&r>0?Math.hypot(f,r):Math.max(f,r);
}
const frame=p=>al.frameLocal(p.x,p.z,p.platform==='south'?130:372);
const LONG=60*60*5;   // five minutes of service: about ten arrivals at each terminal
let longRun=null;
function long(){
  if(longRun)return longRun;
  const log={frames:[],boarded:{south:0,north:0},alighted:{south:0,north:0},watching:{south:0,north:0},minWaiting:{south:99,north:99},
    firstSeen:new Map(),lastSeen:new Map(),transitions:[],issues:[],minGap:Infinity,minCar:Infinity};
  let prev=new Map();
  run(LONG,{each(people,cars,riders,t){
    const now=new Map(people.map(p=>[p.id,p]));
    const poses=cars.map(c=>({c,pose:carPose(al,c)}));
    const waiting={south:0,north:0};
    for(const p of people){
      if(p.activity==='watching')log.watching[p.platform]++;
      if(p.visible&&(p.activity==='waiting'||p.activity==='watching'||p.activity==='queueing'))waiting[p.platform]++;
      const was=prev.get(p.id);
      if(!was)log.firstSeen.set(p.id,{t,p});
      if(was&&was.activity==='boarding'&&p.activity==='aboard')log.boarded[was.platform]++;
      if(was&&was.activity==='aboard'&&p.activity==='alighting')log.alighted[p.platform]++;
      if(was&&was.visible!==p.visible)log.transitions.push({t,p,was});
      if(!p.visible)continue;
      // Every visible rider: on its platform band, or in an open door's corridor of a standing car.
      const P=PLATFORMS[p.platform],{a,d}=frame(p),inset=insetOf(P,d);
      const onBand=d>=P.band[0]-1e-6&&d<=P.band[1]+1e-6&&a>=P.along[0]-1e-6&&a<=P.along[1]+1e-6;
      if(!onBand){
        const car=poses.find(({c})=>c.mode==='dwell'&&c.door>=.98&&c.leg===P.departLeg&&boxDistance(p.x,p.z,carPose(al,c))<1.2);
        const doorA=car&&[P.boardDoor,P.alightDoor].map(i=>al.frameLocal(car.pose.x,car.pose.z,a).a-(P.departLeg==='nb'?1:-1)*DOOR_TABLE[i].lz);
        const inDoor=doorA&&doorA.some((da,k)=>Math.abs(a-da)<=DOOR_TABLE[k?P.alightDoor:P.boardDoor].half-.25);
        if(!inDoor||!(p.activity==='boarding'||p.activity==='alighting'))log.issues.push(`t=${t} ${p.id} ${p.activity} off the band at a=${a.toFixed(2)} d=${d.toFixed(2)}`);
      }
      // Never in a traffic lane, never on the open rail side.
      if(P.kind==='strip'&&d>-7.35-.25)log.issues.push(`t=${t} ${p.id} in the northbound carriageway d=${d.toFixed(2)}`);
      if(inset>-.25&&!(p.activity==='boarding'||p.activity==='alighting'))log.issues.push(`t=${t} ${p.id} at the car wall while ${p.activity}`);
      for(const {c,pose} of poses){
        const gap=boxDistance(p.x,p.z,pose);
        const moving=!(c.mode==='dwell'&&c.door>=.98);
        if(moving)log.minCar=Math.min(log.minCar,gap);
        if(moving&&gap<.45)log.issues.push(`t=${t} ${p.id} ${gap.toFixed(2)} m from moving or closing ${c.id}`);
      }
      // Feet on the drawn surface.
      const want=P.kind==='island'?al.railTop(a,Math.max(d,P.band[0]-.6))+ISLAND_TOP:stone(p.x,p.z);
      if(onBand&&(want===null||Math.abs(p.y-want)>.012))log.issues.push(`t=${t} ${p.id} ${p.activity} foot ${p.y.toFixed(3)} vs surface ${want} at a=${a.toFixed(2)} d=${d.toFixed(2)}`);
      if(P.kind==='island'&&onBand){
        const I=LAYOUT.island;
        if(a<I.a0+.25+.12||a>I.a1-.25-.12||d>I.inner-.25||d<I.outer+.25)log.issues.push(`t=${t} ${p.id} body off the island a=${a.toFixed(2)} d=${d.toFixed(2)}`);
      }
    }
    log.minWaiting.south=Math.min(log.minWaiting.south,waiting.south);log.minWaiting.north=Math.min(log.minWaiting.north,waiting.north);
    // No two visible bodies in one place; no id twice.
    const vis=people.filter(p=>p.visible);
    assert.equal(new Set(people.map(p=>p.id)).size,people.length,'ids are unique at t='+t);
    for(let i=0;i<vis.length;i++)for(let j=i+1;j<vis.length;j++){const g=Math.hypot(vis[i].x-vis[j].x,vis[i].z-vis[j].z);if(g<log.minGap)log.minGap=g;}
    for(const [id,was] of prev)if(!now.has(id))log.lastSeen.set(id,{t,p:was});
    if(t%600===0)log.frames.push({t,people:people.length,visible:vis.length});
    prev=now;
  }});
  longRun=log;return log;
}

test('platform geometry is the drawn strip and island, clear of traffic and the car body',()=>{
  // Doors are model.js DOORS[0] and DOORS[1].
  for(const [i,door] of DOOR_TABLE.entries()){
    const [z0,z1,side]=DOORS[i];
    assert.equal(side,1);assert.ok(Math.abs((z0+z1)/2-door.lz)<1e-9&&Math.abs((z1-z0)/2-door.half)<1e-9);
  }
  const F=PLATFORMS.south,W=PLATFORMS.north;
  // Ferry strip: kerb line of the 14.7 m carriageway, 2.35 m of stone, car body 0.33 m west.
  assert.ok(Math.abs(F.edge-(-7.35-CURB_WIDTH))<.01&&Math.abs(wallD(F)-(LAYOUT.nb+HW))<1e-9);
  for(let a=F.along[0];a<=F.along[1];a+=.5)for(const d of [F.band[0]-.24,F.band[1]+.24,(F.band[0]+F.band[1])/2]){
    const p=al.frameWorld(a,d);
    assert.ok(stone(p.x,p.z)!==null,`strip stone under a=${a} d=${d}`);
  }
  // Island band stays a body radius inside the island and off its ramps.
  const I=LAYOUT.island;
  assert.ok(W.band[1]<=I.inner-.4+1e-9&&W.band[0]>=I.outer+.4&&W.along[0]>=I.a0+.25+.12&&W.along[1]<=I.a1-.25-.12);
  // Every lane, slot, queue and cluster point is inside its band.
  for(const P of [F,W])for(const [a,d] of [...P.slots,...P.cluster,...P.queue.map(([o,d])=>[P.terminalA,d]),[P.portal,P.laneIn],[P.portal,P.laneOut]])
    assert.ok(d>=P.band[0]&&d<=P.band[1]&&(a>=P.along[0]&&a<=P.along[1]),`${P.id} point ${a},${d}`);
  // From the cab's start, both Washington St and the Ferry Building's far access point are out of sight.
  assert.ok(hiddenFrom(CAB_START,model.plats.south.farXZ.x,model.plats.south.farXZ.z)&&hiddenFrom(CAB_START,model.plats.north.portalXZ.x,model.plats.north.portalXZ.z));
  assert.ok(!hiddenFrom(CAB_START,model.plats.south.portalXZ.x,model.plats.south.portalXZ.z),'the Ferry Building near end is in view at the start');
  // The promenade crowd walks the bay side only, so it never shares the median strip with riders.
  assert.deepEqual(AREAS.find(a=>a.id==='ferry').sides,[1]);
  // Default strip height (no curbs given) stays within 3 cm of the drawn stone.
  const plain=createRiderModel(al,{ground});
  for(let a=F.along[0];a<=F.along[1];a+=3){const p=al.frameWorld(a,-8.6);assert.ok(Math.abs(plain.platformY(F,a,-8.6)-stone(p.x,p.z))<.03);}
});

test('the opening is occupied: small groups wait at the Ferry Building and riders board and alight',()=>{
  const opening=[];
  run(60*8,{each(people,cars,riders,t){if(t===0||t===60*3||t===60*7)opening.push({t,people,groups:new Set(riders.riders.filter(r=>r.plat==='south'&&r.state==='waiting').map(r=>r.group)).size});}});
  const [t0,t3]=opening;
  const ferry=t0.people.filter(p=>p.platform==='south'&&p.visible);
  assert.ok(ferry.length>=9,`${ferry.length} people at the Ferry Building at the start`);
  assert.ok(t0.groups>=4,`${t0.groups} waiting groups`);
  assert.ok(t0.people.filter(p=>p.platform==='north'&&p.visible).length>=5,'Washington St is occupied');
  assert.ok(t0.people.some(p=>p.activity==='leaving'),'riders who just got off walk away');
  assert.ok(t0.people.filter(p=>!p.visible&&p.activity==='aboard').length>=5,'riders are aboard both cars');
  assert.ok(t3.people.some(p=>p.platform==='south'&&(p.activity==='queueing'||p.activity==='boarding')),'someone goes for the open door');
  for(const p of t0.people)assert.ok(p.id>=ID_BASE&&p.id<ID_BASE+ID_SPAN&&p.id<900000);
});

test('a full cycle: riders board and alight at both terminals and watch arriving cars',()=>{
  const log=long();
  for(const id of ['south','north']){
    assert.ok(log.boarded[id]>=10,`${log.boarded[id]} boardings at ${id}`);
    assert.ok(log.alighted[id]>=10,`${log.alighted[id]} alightings at ${id}`);
    assert.ok(log.watching[id]>0,`riders at ${id} watch an arriving car`);
  }
  assert.ok(log.minWaiting.south>=2,`Ferry Building never empties (min ${log.minWaiting.south})`);
  assert.ok(log.minWaiting.north>=1,`Washington St never empties (min ${log.minWaiting.north})`);
});

test('door clearance: riders stay on the platform and keep clear of moving and closing cars',()=>{
  const log=long();
  assert.deepEqual(log.issues.slice(0,8),[],log.issues.length+' issues');
  assert.ok(log.minCar>=.45,`closest to a moving car ${log.minCar.toFixed(2)} m`);
});

test('no duplicate bodies; appear and vanish only inside a car body or out of sight',()=>{
  const log=long();
  assert.ok(log.minGap>=.36,`closest two visible riders ${log.minGap.toFixed(3)} m`);
  // Visibility changes only in a door corridor with the body inside the car's wall.
  for(const {t,p} of log.transitions){
    assert.ok(p.activity==='boarding'||p.activity==='alighting'||p.activity==='aboard',`t=${t} ${p.id} changed visibility while ${p.activity}`);
    const {d}=frame(p.visible?p:{...p,platform:p.platform});
    if(p.platform)assert.ok(insetOf(PLATFORMS[p.platform],d)>=HIDE_INSET-.05,`t=${t} ${p.id} body not inside the wall`);
  }
  // New visible riders start out of the cab's sight; vanishing riders leave out of sight or from inside a car.
  for(const [id,{t,p}] of log.firstSeen){
    if(t===0||!p.visible)continue;
    assert.ok(hiddenFrom(CAB_START,p.x,p.z),`rider ${id} appeared in sight at t=${t}`);
  }
  for(const [id,{t,p}] of log.lastSeen){
    if(!p.visible)continue;
    assert.ok(hiddenFrom(CAB_START,p.x,p.z),`rider ${id} vanished in sight at t=${t} (${p.activity})`);
  }
});

test('a cab driving north past both platforms never sees a rider appear or vanish',()=>{
  const at=t=>{const p=route.at(Math.min(470,24+t*DT*8),0);return {x:p.x,z:p.z,heading:p.heading,speed:8};};
  let prev=new Map(),issues=[];
  run(60*75,{cab:at,each(people,cars,riders,t){
    const cab=at(t),now=new Map(people.map(p=>[p.id,p]));
    for(const p of people)if(p.visible&&!prev.has(p.id)&&t>0&&!hiddenFrom(cab,p.x,p.z))issues.push(`t=${t} ${p.id} appeared ${p.activity}`);
    for(const [id,p] of prev)if(p.visible&&!now.has(id)&&!hiddenFrom(cab,p.x,p.z))issues.push(`t=${t} ${id} vanished ${p.activity}`);
    prev=now;
  }});
  assert.deepEqual(issues,[]);
});

test('riders step out of the way of a cab on the platform',()=>{
  const at=al.frameWorld(162,-8.55),cab={x:at.x,z:at.z,heading:Math.atan2(at.tx,-at.tz),speed:0};
  let worst=Infinity;
  run(60*20,{cab:t=>t<60?CAB_START:cab,each(people,cars,riders,t){
    if(t<60*6)return;
    for(const p of people)if(p.visible){
      const s=Math.sin(cab.heading),c=Math.cos(cab.heading),dx=p.x-cab.x,dz=p.z-cab.z;
      const f=Math.abs(dx*s-dz*c)-2.2,r=Math.abs(dx*c+dz*s)-.95;
      worst=Math.min(worst,f>0&&r>0?Math.hypot(f,r):Math.max(f,r));
    }
  }});
  assert.ok(worst>.25,`a rider stays ${worst.toFixed(2)} m from the parked cab's body`);
});

test('deterministic and pure: same ticks, same riders; inputs are never mutated',()=>{
  const freeze=o=>{if(o&&typeof o==='object'&&!Object.isFrozen(o)){Object.freeze(o);for(const v of Object.values(o))freeze(v);}return o;};
  const digests=[];
  for(const k of [0,1]){
    let cars=initialState(al),riders=initialRiders(model),h=[];
    for(let t=0;t<60*90;t++){
      cars=stepStreetcars(al,cars,{});
      const input=k?freeze({cars:structuredClone(cars.cars),cab:CAB_START}):{cars:cars.cars,cab:CAB_START};
      riders=stepRiders(model,k?freeze(riders):riders,input);
      if(t%300===0)h.push(ridersDigest(riders));
    }
    assert.doesNotThrow(()=>JSON.parse(JSON.stringify(riders)));
    digests.push(h.join(','));
  }
  assert.equal(digests[0],digests[1]);
  const src=fs.readFileSync(new URL('./riders.mjs',import.meta.url),'utf8')+fs.readFileSync(new URL('./platforms.mjs',import.meta.url),'utf8');
  assert.ok(!/Math\.random|Date\.now|performance\.now|from 'three'/.test(src),'no clock, randomness or three.js');
});
