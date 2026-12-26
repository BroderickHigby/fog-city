import {trimJunctionCurbs} from './embarcadero/curbs.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {prepareStreetDetail} from './world.mjs';
import {prepareWorld} from './world.mjs';
import {spawnCab,advanceCab,tourInput,startFare,clearFareStop,updateFare,fareTarget,DT} from './journey.mjs';
import {makeCurbs,CURB_HEIGHT} from './curbs.mjs';
import {stepCurb,wheelSupports,restingSuspension} from './suspension.mjs';
import {propsFromStreetDetail,propsNear} from '../src/sim/props.ts';
import {makeIntersections,drivingRule} from './intersections.mjs';
import {createParked} from './parked.mjs';
import {createTraffic,followingSpeed} from './traffic.mjs';
import {makeCar,bodyAfter,CAR} from '../src/sim/car.ts';
import {buildWorld} from '../src/sim/world.ts';
const read=f=>fs.readFileSync(new URL('../public/tiles/sf/'+f,import.meta.url));
const {route,world,roads}=prepareWorld(read('world.colliders.bin'),JSON.parse(read('roads.json')),JSON.parse(read('boundary.json')));
const file=n=>JSON.parse(read(n+'.json'));
const {furniture,markings,signs}=prepareStreetDetail({furniture:file('street-furniture'),markings:file('street-markings'),signs:file('street-signs')});
const intersections=makeIntersections(roads,file('signals'),markings,furniture);
world.props=propsFromStreetDetail({furniture,trees:file('street-trees'),signs});
const curb=trimJunctionCurbs(makeCurbs(route,roads,world),{roads,world});
const parked=createParked(world,roads,route,file('parking'));
const clearStop=place=>clearFareStop(world,curb,parked,place);
const flat=buildWorld([]);
const neutral={throttle:0,steer:0,brake:0,actions:0};
test('the real waterfront connects Ferry Building through the Presidio to Crissy Field, with a completed optional fare',()=>{
  let car=spawnCab(world,route),fare=startFare(route,24,clearStop),susp=restingSuspension(wheelSupports(car,curb.contact));
  const traffic=createTraffic(world,route,roads,intersections),rules=intersections.forRoute(route),state={};
  const phases=new Set(),streets=new Set(),signalsWaited=new Set();let arrived=false;
  for(let t=0;t<60*1800;t++){
    const pos=route.nearest(car.x,car.z),signal=drivingRule(rules,state,intersections.controls,pos.s,car.speed,t+1),passenger=fareTarget(fare);
    const stop=signal&&(!passenger||signal.s<passenger.s)?signal:null,waiting=!!stop&&Math.abs(stop.s-pos.s)<4&&Math.abs(car.speed)<1;
    if(waiting&&stop.kind==='signal')signalsWaited.add(stop.node);
    const input=tourInput(route,car,pos,stop??passenger,followingSpeed(car,traffic.vehicles,17,{route,pos,lane:route.lane(pos.s)})),fixtures=propsNear(world,car.x,car.z,9).map(p=>({x:p.x,z:p.z,r:p.r,person:false}));
    const contacts=[],advanced=advanceCab(world,car,input,[...fixtures,...parked.nearby(car),...traffic.nearby(car)],contacts,.88*susp.traction),result=stepCurb(advanced,susp,curb.contact,DT,car);
    parked.update(contacts);traffic.update(contacts,result.car,t+1);
    car=result.car;susp=result.suspension;fare=updateFare(fare,car,DT,waiting);
    phases.add(fare.phase);streets.add(route.street(pos.s).name);
    if(route.length-pos.s<8&&car.speed<.3){arrived=true;break;}
  }
  assert.equal(route.districts.at(-1).name,'Crissy Field');
  assert(arrived,'stopped at '+route.nearest(car.x,car.z).s+' m, hits '+car.hits);assert(signalsWaited.size>=4);assert.equal(car.hits,0);assert.deepEqual([...phases],['pickup','drop','complete']);
  for(const name of ['The Embarcadero','Beach St','Bay St','Marina Blvd','Mason St'])assert(streets.has(name));
});
test('the curb found by a tyre matches the rendered edge and the crossing remains flush',()=>{
 const seg=curb.segments.find(s=>s.a.x>20&&s.a.x<110&&s.len>2);
 assert(seg);const {a,b}=seg, x=(a.x+b.x)/2,z=(a.z+b.z)/2;
 assert.equal(curb.contact(x-a.nx*.35,z-a.nz*.35),0);
 assert.equal(curb.contact(x+a.nx*.5,z+a.nz*.5),CURB_HEIGHT);
 const junction=route.at(route.streets[1].s);assert.equal(curb.contact(junction.x,junction.z),0);
});
test('a diagonal ledge crossing lifts the first wheel, slows the cab, then settles on top',()=>{
 const support=(x,z)=>x>0?CURB_HEIGHT:0;
 let car={...makeCar(-2,0,.54),speed:8},s=restingSuspension(),first=null,maxRoll=0,slowed=false;
 for(let tick=0;tick<250;tick++){
   if(tick<95){car.x+=Math.sin(car.heading)*8*DT;car.z-=Math.cos(car.heading)*8*DT;}
   const before=car.speed,r=stepCurb(car,s,support,DT);car=r.car;s=r.suspension;
   if(!first&&s.supports.some(x=>x>0))first=s.supports;
   slowed||=car.speed<before;maxRoll=Math.max(maxRoll,Math.abs(s.roll));
 }
 assert.equal(first.filter(Boolean).length,1);assert(maxRoll>.025);assert(slowed);
 assert(Math.abs(s.offset-CURB_HEIGHT)<.002);assert(Math.abs(s.roll)<.002);
});
test('braking into a turn and releasing produces measurable lateral slip then renewed grip',()=>{
 let car=makeCar(0,0,0);for(let i=0;i<350;i++)car=advanceCab(flat,car,{...neutral,throttle:1});
 const before=car.speed;let lowestGrip=1,peakSide=0;
 for(let i=0;i<48;i++){car=advanceCab(flat,car,{...neutral,steer:1,brake:1});lowestGrip=Math.min(lowestGrip,car.grip);peakSide=Math.max(peakSide,Math.abs(car.lateral));}
 assert(lowestGrip<.6&&peakSide>.5);assert(car.speed<before);
 for(let i=0;i<130;i++)car=advanceCab(flat,car,neutral);assert(car.grip>.98);assert(Math.abs(car.lateral)<peakSide*.15);
});
test('a light roadside object receives the opposite collision impulse',()=>{
 let car={...makeCar(0,0,0),speed:9};
 const body={x:.4,z:-2.45,vx:0,vz:0,mass:3.6,key:'cone'},circle={x:body.x,z:body.z,r:.22,body,person:false};
 const contacts=[];for(let t=0;t<5&&!contacts.length;t++)car=advanceCab(flat,car,neutral,[circle],contacts);
 assert.equal(contacts.length,1);const hit=contacts[0],after=bodyAfter(body,hit);
 assert(after.vz<0&&car.speed>6);assert(Math.abs(after.vz*body.mass+hit.j*hit.nz+hit.jt*hit.tz)<1e-5);assert(body.mass<CAR.mass);
});

test('tyres unload at speed, lose grip in the air, and settle after landing',()=>{
  function cross(speed){
    let car={...makeCar(-3,0,Math.PI/2),speed},s=restingSuspension();
    let airborneTicks=0,peak=0,pitch=0;
    const sidewalk=x=>CURB_HEIGHT*Math.max(0,Math.min(1,(x+.12)/.24,(3.72-x)/.24));
    for(let tick=0;tick<400;tick++){
      car.x+=car.speed*DT;
      ({car,suspension:s}=stepCurb(car,s,sidewalk,DT));
      if(s.groundedWheels===0){airborneTicks++;assert(s.traction<.02);}
      peak=Math.max(peak,s.offset);pitch=Math.max(pitch,Math.abs(s.pitch));
    }
    return {s,airborneTicks,peak,pitch};
  }
  const slow=cross(5),fast=cross(25);
  assert.equal(slow.airborneTicks,0);assert(slow.pitch>.06);
  assert(fast.airborneTicks>2&&fast.airborneTicks<20);
  assert(fast.peak>CURB_HEIGHT-.02&&fast.peak<CURB_HEIGHT+.05);// (firm, 2026-12-24: over the curb without a leap)
  assert.equal(fast.s.groundedWheels,4);
  assert.equal(fast.s.atRest,true);assert.equal(fast.s.offset,0);
});
test('only the velocity component pointing across a straight kerb gets a climbing impulse',()=>{
  let car={...makeCar(-2,0,0),speed:15,lateral:5},s=restingSuspension();
  const step=x=>CURB_HEIGHT*Math.max(0,Math.min(1,(x+.12)/.24));
  for(let tick=0;tick<38;tick++){
    car.x+=car.lateral*DT;car.z-=car.speed*DT;
    ({car,suspension:s}=stepCurb(car,s,step,DT));
  }
  assert.equal(car.speed,15);assert(car.lateral<4.8);assert(car.lateral>0);
});

test('fares along the waterfront select an open curb beside a clear passenger position',()=>{
  for(let s=24;s<route.length-330;s+=142){
    const f=startFare(route,s,clearStop);assert(f,'fare at '+s);
    assert(f.pickup.s>s&&f.drop.s>f.pickup.s);
    assert(clearStop(f.pickup));assert(clearStop(f.drop));
  }
});
test('a parked car takes an impact at its measured body width and rolls to rest',()=>{
  assert(parked.cars.length>10);
  const v=parked.cars.find(v=>v.model.id==='sedan'),{x,z,heading}=v.state;
  const along=v.model.lengthM/2+2.1,sin=Math.sin(heading),cos=Math.cos(heading);
  let cab={...makeCar(x-along*sin,z+along*cos,heading),speed:9},hits=[];
  for(let i=0;i<8&&!hits.length;i++){
    cab=advanceCab(world,cab,neutral,parked.nearby(cab),hits);
    parked.update(hits);
  }
  assert(hits.some(h=>h.key===v.id));
  assert(cab.speed<8);assert(v.state.speed>1);
  for(let i=0;i<500;i++)parked.update([]);
  assert(Math.hypot(v.state.x-x,v.state.z-z)>.12);assert(!v.awake);
  parked.reset();assert.equal(v.state.x,x);assert.equal(v.state.z,z);
});
test('the fare waits at the curb until its passenger actually boards',()=>{
  let fare=startFare(route,24,clearStop);
  const car={...spawnCab(world,route),...fare.pickup,speed:0};
  for(let i=0;i<150;i++)fare=updateFare(fare,car,DT,false,false);
  assert.equal(fare.phase,'pickup');
  fare=updateFare(fare,car,DT,false,true);
  assert.equal(fare.phase,'drop');
});

test('Marina traffic parks parallel with room for the returning taxi at the bend', () => {
  const traffic = createTraffic(world, route, roads, intersections);
  const parkedAtBend = traffic.vehicles.find(v => {
    const end = v.path.at(v.path.length - 17);
    return v.kind === 'side street' && Math.hypot(end.x + 3551, end.z + 1058) < 8;
  });
  assert(parkedAtBend, 'expected a vehicle with a Marina Boulevard parking destination');
  const path = parkedAtBend.path, stop = path.length - 17, start = stop - 110;
  const p = path.at(start,path.lane(start));
  parkedAtBend.s = start;
  parkedAtBend.state = {...makeCar(p.x,p.z,p.heading), speed:9};
  parkedAtBend.active = true;
  // Traffic now carries on past the end of its street (traffic.mjs); it still pulls in to the kerb like
  // this where a street goes no further, and stands there a few seconds before it leaves.
  parkedAtBend.deadEnd = true;
  const distantPlayer = {x:p.x+300,z:p.z+300};
  for(let tick=0;tick<1800;tick++) {
    traffic.update([],distantPlayer,tick);
    if (Math.abs(parkedAtBend.state.speed)<.1 && Math.abs(path.nearest(parkedAtBend.state.x,parkedAtBend.state.z).s-stop)<2) break;
  }
  const car = parkedAtBend.state, pos = path.nearest(car.x,car.z);
  const angle = car.heading - path.at(pos.s).heading;
  const model = parkedAtBend.model;
  const across = Math.abs(Math.cos(angle))*model.totalWidthM/2 + Math.abs(Math.sin(angle))*model.lengthM/2;
  assert(Math.abs(car.speed)<.1 && Math.abs(pos.s-stop)<2);
  assert(pos.d - path.lane(pos.s) - across - CAR.halfWidth > .25);
});
