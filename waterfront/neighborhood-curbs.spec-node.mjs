import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import crypto from 'node:crypto';
import * as T from 'three';
import {prepareWorld,prepareStreetDetail} from './world.mjs';
import {correctPresidioStreetDetail} from './presidio/street-detail.mjs';
import {spawnCab,advanceCab,tourInput,startFare,updateFare,fareTarget,DT} from './journey.mjs';
import {makeCurbs,CURB_HEIGHT,CURB_WIDTH,CURB_COLORS,curbGeometry,segmentHeight,withEndRamps,RAMP_M} from './curbs.mjs';
import {createNeighborhoodCurbs,CHUNK_M,CURB_REACH_M,WALL_ROOM_M,NEIGHBORHOOD_DEFAULTS,BYTES_PER_SEGMENT} from './neighborhood-curbs.mjs';
import {stepCurb,wheelSupports,restingSuspension,wheelOffsets} from './suspension.mjs';
import {makeIntersections,drivingRule} from './intersections.mjs';
import {createTraffic} from './traffic.mjs';
import {makePath,pathPoint,projectOnPath} from '../src/sim/roads.ts';
import {propsFromStreetDetail,propsNear} from '../src/sim/props.ts';
import {groundWater,nearbyBuildings,blocksBand,pointInPolygon} from '../src/sim/world.ts';
import {CAR} from '../src/sim/car.ts';

const read=f=>fs.readFileSync(new URL('../public/tiles/sf/'+f,import.meta.url));
const file=n=>JSON.parse(read(n+'.json'));
// The same street data the game loads (world.mjs loadWorld): corrected roads and street detail.
const {route,world,roads}=prepareWorld(read('world.colliders.bin'),file('roads'),file('boundary'));
// (world.mjs prepareStreetDetail: the Embarcadero's corrected junctions too; the shipped Green St
// corner post stands in the northbound lane the median joins of 2026-11-29 straightened)
const {markings,furniture,signs}=prepareStreetDetail({markings:file('street-markings'),furniture:file('street-furniture'),signs:file('street-signs')});
world.props=propsFromStreetDetail({furniture,trees:file('street-trees'),signs});
const curbs=makeCurbs(route,roads,world);
const edgeById=new Map(roads.edges.map(e=>[e.id,e]));
const nodeById=new Map(roads.nodes.map(n=>[n.id,n]));
const routeIds=new Set(route.streets.map(s=>s.id));
const angle=v=>Math.atan2(Math.sin(v),Math.cos(v)),clamp=(v,a,b)=>Math.min(b,Math.max(a,v));
const wheelsOf=car=>{const sin=Math.sin(car.heading),cos=Math.cos(car.heading);return wheelOffsets.map(([r,b])=>[car.x+cos*r-sin*b,car.z+sin*r+cos*b]);};
const hash=v=>crypto.createHash('sha256').update(JSON.stringify(v)).digest('hex');
const segKey=s=>s.edge+'/'+s.side+'/'+s.k;
const wide={maxLiveChunks:1e6,maxLiveSegments:1e9,unloadM:1e9,behindUnloadM:1e9};

// Every chunk within 200 m of the route, generated once and shared by the audits below.
const audit=createNeighborhoodCurbs(roads,world,{route,markings});
const region=(()=>{
  const xs=route.path.xs,zs=route.path.zs,out=[];
  for(let cx=Math.floor((Math.min(...xs)-200)/CHUNK_M);cx<=Math.floor((Math.max(...xs)+200)/CHUNK_M);cx++)
    for(let cz=Math.floor((Math.min(...zs)-200)/CHUNK_M);cz<=Math.floor((Math.max(...zs)+200)/CHUNK_M);cz++)out.push(audit.inspectChunk(cx,cz));
  return out;
})();
const regionSegments=region.flatMap(c=>c.segments);

test('the route keeps makeCurbs, and side-street curbs never reach route pavement',()=>{
  const before=hash(curbs.segments);
  const hood=createNeighborhoodCurbs(roads,world,{route,markings,...wide});
  for(let s=0;s<route.length;s+=60)hood.prime(route.at(s));
  assert.equal(hash(curbs.segments),before,'route segments are not touched');
  assert.equal(hood.liveChunks().flatMap(c=>c.segments).filter(s=>routeIds.has(s.edge)).length,0);
  const both=hood.contactWith(curbs.contact);
  let samples=0;
  for(let s=0;s<route.length;s+=.5){
    const half=route.street(s).width/2-.13;
    for(let o=-half;o<=half;o+=.25){
      const p=route.at(s,o);samples++;
      assert.equal(hood.contact(p.x,p.z),0,'side-street curb on the route at '+s.toFixed(1)+' m, offset '+o.toFixed(2));
      assert.equal(both(p.x,p.z),curbs.contact(p.x,p.z));
    }
  }
  assert(samples>300000);
});

test('the full waterfront tour is bit-identical with side-street curbs streaming',()=>{
  const intersections=makeIntersections(roads,file('signals'),markings,furniture),rules=intersections.forRoute(route);
  function tour(hood){
    const contact=hood?hood.contactWith(curbs.contact):curbs.contact;
    let car=spawnCab(world,route),fare=startFare(route,24),susp=restingSuspension(wheelSupports(car,contact));
    hood?.prime(car);
    const traffic=createTraffic(world,route,roads,intersections),state={},trace=crypto.createHash('sha256');
    let t=0;
    for(;t<60*1800;t++){
      hood?.update(car);
      const pos=route.nearest(car.x,car.z),signal=drivingRule(rules,state,intersections.controls,pos.s,car.speed,t+1),passenger=fareTarget(fare);
      const stop=signal&&(!passenger||signal.s<passenger.s)?signal:null,waiting=!!stop&&Math.abs(stop.s-pos.s)<4&&Math.abs(car.speed)<1;
      const input=tourInput(route,car,pos,stop??passenger),fixtures=propsNear(world,car.x,car.z,9).map(p=>({x:p.x,z:p.z,r:p.r,person:false}));
      const contacts=[],advanced=advanceCab(world,car,input,[...fixtures,...traffic.nearby(car)],contacts,.88*susp.traction),result=stepCurb(advanced,susp,contact,DT);
      traffic.update(contacts,result.car,t+1);
      car=result.car;susp=result.suspension;fare=updateFare(fare,car,DT,waiting);
      trace.update(JSON.stringify([car.x,car.z,car.heading,car.speed,susp.offset,susp.roll,susp.pitch]));
      if(route.length-pos.s<8&&car.speed<.3)break;
    }
    return {ticks:t,trace:trace.digest('hex'),phase:fare.phase,stats:hood?.stats()};
  }
  const plain=tour(null),streamed=tour(createNeighborhoodCurbs(roads,world,{route,markings}));
  assert(plain.ticks<60*1800,'the tour arrives');
  assert.equal(streamed.ticks,plain.ticks);assert.equal(streamed.trace,plain.trace);assert.equal(streamed.phase,'complete');
  assert(streamed.stats.generated>40&&streamed.stats.evicted>0,'chunks streamed in and out along the 6.24 km');
});

// Leave Bay St at its junction with Jones St (DataSF edge c7600000), turn right,
// hold the northbound lane, then steer into the east curb.
const JONES='c7600000';
function offRouteDrive(options={},contactMode='both'){
  const edge=edgeById.get(JONES),a=nodeById.get(edge.a);
  const fromA=route.nearest(a.x,a.z).dist<2,pts=fromA?edge.points:edge.points.slice().reverse();
  const street=makePath(pts.map(p=>p[0]),pts.map(p=>p[1])),hw=edge.widthM/2,junction=route.nearest(pts[0][0],pts[0][1]).s;
  const shownAt=new Map(),handles=new Set();let tick=0;
  const hood=createNeighborhoodCurbs(roads,world,{route,markings,...options,
    onAdd:c=>{const h={key:c.key,vertices:c.geometry().vertexCount};shownAt.set(c.key,tick);handles.add(h);return h;},
    onRemove:(c,h)=>{assert(handles.delete(h),'each mesh is removed once');}});
  const contact=contactMode==='both'?hood.contactWith(curbs.contact):curbs.contact;
  let car=spawnCab(world,route,junction-70),s=restingSuspension(wheelSupports(car,contact)),phase=1;
  hood.prime(car);
  const log=[];
  for(tick=1;tick<60*24;tick++){
    hood.update(car);
    const rp=route.nearest(car.x,car.z),sp=projectOnPath(street,car.x,car.z);
    if(phase===1&&rp.s>=junction-10)phase=2;
    if(phase===2&&sp.s>=30)phase=3;
    let target=route.at(rp.s+9,route.lane(rp.s)),speed=8;
    if(phase>1){const p=pathPoint(street,Math.max(sp.s,0)+(phase===2?7:9)),lat=phase===2?2.6:hw+1.2;target={x:p.x-p.tz*lat,z:p.z+p.tx*lat};speed=6;}
    const v=Math.max(0,car.speed),err=angle(Math.atan2(target.x-car.x,-(target.z-car.z))-car.heading);
    const input={throttle:clamp((speed-v)*.55,0,1),brake:clamp((v-speed)*.32,0,1),steer:clamp(err*(1.85+v*.17)-car.yawRate*.32,-1,1),actions:0};
    const fixtures=propsNear(world,car.x,car.z,9).map(p=>({x:p.x,z:p.z,r:p.r,person:false}));
    const moved=advanceCab(world,car,input,fixtures,[],s.traction);
    ({car,suspension:s}=stepCurb(moved,s,contact,DT));
    const wheels=wheelsOf(car);
    log.push({tick,phase,car,kick:Math.hypot(car.speed-moved.speed,car.lateral-moved.lateral),s,wheels,route:wheels.map(w=>curbs.contact(...w)),hood:wheels.map(w=>hood.contact(...w)),ready:wheels.every(w=>hood.ready(...w)),
      routeDist:rp.dist,along:sp.s,lateral:sp.d});
  }
  return {log,hood,hw,shownAt,handles,trace:hash(log.map(l=>[l.car.x,l.car.z,l.car.heading,l.car.speed,l.s.offset]))};
}

test('off-route witness: the cab leaves Bay St, turns onto Jones St and climbs a streamed curb',()=>{
  assert.equal(edgeById.get(JONES).name,'Jones St');assert(!routeIds.has(JONES));
  const {log,hood,hw,shownAt}=offRouteDrive();
  assert.equal(log[0].phase,1);assert(log[0].routeDist<2,'the drive starts in the route lane');
  assert(log.every(l=>l.ready),'contact is ready under every wheel on every step');
  const off=log.filter(l=>l.phase>1);
  assert(off.every(l=>l.route.every(h=>h===0)),'no route curb is involved after the turn');
  const first=off.find(l=>l.s.supports.some(h=>h>0));
  assert(first&&first.phase===3,'the first curb contact is on Jones St');
  assert(first.routeDist>20,'the cab is '+first.routeDist.toFixed(1)+' m from the route');
  assert(first.along>10&&first.along<95&&Math.abs(first.lateral)<hw+CURB_WIDTH,'on the Jones St carriageway');
  // (a tyre meets the kerb edge with the front of its disc, before its hub is over it: kerb-physics.mjs tyreSupport)
  const disc=(w,d)=>[w[0]+Math.sin(first.car.heading)*d,w[1]-Math.cos(first.car.heading)*d];
  const touched=first.wheels.map((w,i)=>first.s.supports[i]>0?[0,.1,.2,.3,.34].map(d=>disc(w,d)).map(p=>hood.chunkAt(...p)?.segments.find(seg=>segmentHeight(seg,...p)>0)).find(Boolean):null).filter(Boolean);
  assert(touched.length&&touched.every(seg=>seg.edge===JONES),'the strip under the tyre is a Jones St strip');
  assert(first.s.supports.every((h,i)=>h===0||wheelOffsets[i][0]>0),'the right-hand tyres meet the east curb');
  // The chunk was drawn and live at least a second before the tyre arrived.
  assert(shownAt.get(touched[0].chunk)<=first.tick-60,'shown at '+shownAt.get(touched[0].chunk)+', reached at '+first.tick);
  // The body reacts: right tyres reach the top, the cab rolls and rises, the climb takes speed.
  const climb=off.filter(l=>l.tick>=first.tick&&l.tick<first.tick+90);
  assert(climb.some(l=>l.s.supports[1]===CURB_HEIGHT||l.s.supports[3]===CURB_HEIGHT));
  assert(Math.max(...climb.map(l=>Math.abs(l.s.roll)))>.02&&Math.max(...climb.map(l=>l.s.offset))>.05);
  assert(Math.max(...climb.map(l=>l.kick))>.01,'the kerb face pushes back on the climbing tyres');
  // The tyre on top stands on drawn stone: its point is inside that strip's top face.
  const top=climb.find(l=>l.s.supports[1]===CURB_HEIGHT||l.s.supports[3]===CURB_HEIGHT);
  const i=top.s.supports[1]===CURB_HEIGHT?1:3,[wx,wz]=top.wheels[i],chunk=hood.chunkAt(wx,wz),n=chunk.segments.findIndex(seg=>segmentHeight(seg,wx,wz)===CURB_HEIGHT);
  const g=chunk.geometry(),v=k=>[g.positions[(n*12+k)*3],g.positions[(n*12+k)*3+2]];
  assert(n>=0&&pointInPolygon(wx,wz,[v(2),v(3),v(9),v(8)]),'the tyre is over the drawn top face');
  // Without the side-street layer the same drive meets no curb at all.
  const plain=offRouteDrive({},'route');
  assert(plain.log.filter(l=>l.phase>1).every(l=>l.s.supports.every(h=>h===0)));
  assert(Math.max(...plain.log.filter(l=>l.phase>1).map(l=>l.s.offset))<.01);
});

test('physics does not depend on the prefetch budget, and a restart replays the same chunks',()=>{
  const a=offRouteDrive(),b=offRouteDrive({maxChunksPerUpdate:4,maxCandidatesPerUpdate:4000,loadM:96,behindLoadM:40});
  assert.equal(a.trace,b.trace,'same tyre contacts with a different streaming budget');
  const poses=a.log.filter((_,i)=>i%7===0).map(l=>l.car);
  function replay(hood,reset){
    const events=[];
    const start=reset?hood.reset(poses[0]):hood.prime(poses[0]);
    events.push(start.added.map(c=>c.key+':'+hash(c.segments)));
    for(const p of poses){const {added,removed}=hood.update(p);events.push([added.map(c=>c.key+':'+hash(c.segments)),removed.map(c=>c.key)]);}
    return hash(events);
  }
  const hood=createNeighborhoodCurbs(roads,world,{route,markings,maxLiveChunks:14});
  const first=replay(hood,false),again=replay(hood,true),fresh=replay(createNeighborhoodCurbs(roads,world,{route,markings,maxLiveChunks:14}),false);
  assert.equal(again,first);assert.equal(fresh,first);
  // A chunk's stone does not depend on what loaded before it.
  for(const c of hood.liveChunks())assert.equal(hash(audit.inspectChunk(c.cx,c.cz).segments),hash(c.segments));
});

test('a fast cab never outruns contact, prefetch stays in budget and caps, and unloads go behind',()=>{
  const caps={maxLiveChunks:30,maxLiveSegments:2400,maxChunksPerUpdate:1,maxCandidatesPerUpdate:600};
  const shown=new Map(),removedBehind=[];let worst=0,guardAfterPrime=0;
  const hood=createNeighborhoodCurbs(roads,world,{route,markings,...caps,onAdd:c=>{shown.set(c.key,c);return {};},onRemove:c=>{assert(shown.delete(c.key));}});
  // 2.4 km diagonal at the hard speed cap through North Beach and Russian Hill, then back.
  const v=CAR.speedCap,leg=[[-500,-500],[-2300,-1250]],poses=[];
  for(const [from,to] of [[leg[0],leg[1]],[leg[1],leg[0]]]){
    const dx=to[0]-from[0],dz=to[1]-from[1],l=Math.hypot(dx,dz),h=Math.atan2(dx,-dz);
    for(let d=0;d<l;d+=v*DT)poses.push({x:from[0]+dx*d/l,z:from[1]+dz*d/l,heading:h,speed:v,lateral:0});
  }
  hood.prime(poses[0]);
  const guardBase=hood.stats().guardLoads;
  for(const p of poses){
    const before=hood.stats(),{removed}=hood.update(p),after=hood.stats();
    const prefetched=after.generated-before.generated-(after.guardLoads-before.guardLoads);
    assert(prefetched<=caps.maxChunksPerUpdate);
    assert(after.liveChunks<=caps.maxLiveChunks+4&&after.liveSegments<=caps.maxLiveSegments+4*200);
    for(let r=0;r<=3.2;r+=.8)for(let a=0;a<6.28;a+=.79)assert(hood.ready(p.x+r*Math.cos(a),p.z+r*Math.sin(a)),'contact ready within 3.2 m of the cab');
    for(const c of removed){
      const cx=c.x0+CHUNK_M/2-p.x,cz=c.z0+CHUNK_M/2-p.z,f=(cx*Math.sin(p.heading)-cz*Math.cos(p.heading))/Math.hypot(cx,cz);
      removedBehind.push(f<0);
      for(const seg of c.segments)assert.equal(hood.contact((seg.a.x+seg.b.x)/2+seg.a.nx,(seg.a.z+seg.b.z)/2+seg.a.nz),0,'evicted stone has no contact');
    }
    worst=Math.max(worst,after.peakCandidatesInUpdate);
  }
  guardAfterPrime=hood.stats().guardLoads-guardBase;
  const stats=hood.stats();
  assert.equal(guardAfterPrime,0,'prefetch always ran ahead of the guard');
  assert(stats.evicted>20&&removedBehind.filter(Boolean).length/removedBehind.length>.9,'unloads happen behind the cab');
  assert(stats.peakLiveSegments<=caps.maxLiveSegments+4*200&&stats.peakLiveChunks<=caps.maxLiveChunks+4);
  assert(stats.liveBytes<=(caps.maxLiveSegments+4*200)*BYTES_PER_SEGMENT,'live strips stay inside the storage cap');
  assert.equal(shown.size,hood.liveChunks().filter(c=>c.segments.length).length,'every live chunk with stone has its mesh');
  hood.dispose();assert.equal(shown.size,0,'dispose removes every mesh');
  assert.throws(()=>hood.update(poses[0]));
});

test('the guard loads contact at once after a teleport and with no prefetch budget at all',()=>{
  const hood=createNeighborhoodCurbs(roads,world,{route,markings,maxChunksPerUpdate:0});
  const jump={x:-2040,z:-1110,heading:0,speed:0,lateral:0};
  assert.equal(hood.ready(jump.x,jump.z),false);
  hood.update(jump);
  assert(hood.ready(jump.x,jump.z)&&hood.stats().guardLoads>0&&hood.stats().guardLoads<=4,'recovery or restart lands on ready contact');
  // Only guard loads, 10 s north-west at the hard speed cap: still ready under the cab.
  const v=CAR.speedCap,h=-Math.PI/4;
  for(let t=0;t<600;t++){
    const p={x:-800+Math.sin(h)*v*DT*t,z:-700-Math.cos(h)*v*DT*t,heading:h,speed:v,lateral:0};
    hood.update(p);
    for(const [dx,dz] of [[0,0],[3,0],[-3,0],[0,3],[0,-3]])assert(hood.ready(p.x+dx,p.z+dz));
  }
  assert.equal(hood.stats().generated,hood.stats().guardLoads,'nothing was prefetched');
  // A wall-clock cap of 0 ms still lets one prefetch chunk through per update, never more.
  const timed=createNeighborhoodCurbs(roads,world,{route,markings,maxChunksPerUpdate:8,maxCandidatesPerUpdate:1e9,maxUpdateMs:0});
  timed.update(jump);
  for(let i=0;i<20;i++){const before=timed.stats(),after=(timed.update(jump),timed.stats());assert(after.generated-before.generated-(after.guardLoads-before.guardLoads)<=1);}
  assert(timed.stats().generated>timed.stats().guardLoads,'prefetch still makes progress');
});

test('a cab put down where it stands has its curbs already: prime builds nothing, a restart builds all of them again',()=>{
  // (main.js recoverCab: at the press on Start race the car is put on the grid that it stands on behind the menu)
  const hood=createNeighborhoodCurbs(roads,world,{route,markings}),car={x:-1015,z:755,heading:.4,speed:0,lateral:0};
  const built=hood.prime(car).added.length;
  assert(built>4,`${built} chunks round the cab`);
  for(let i=0;i<30;i++)hood.update(car);
  const {generated}=hood.stats();
  assert.deepEqual(hood.prime(car),{added:[],removed:[]});
  assert.equal(hood.stats().generated,generated);
  hood.reset(car);
  assert(hood.stats().generated>=generated+built);
});

test('a strip has contact only while its mesh is shown',()=>{
  const p={x:-2040,z:-1110,heading:0,speed:0,lateral:0};
  const hidden=createNeighborhoodCurbs(roads,world,{route,markings,onAdd:()=>null});hidden.prime(p);
  const seg=hidden.chunkAt(p.x,p.z).segments[0],mx=(seg.a.x+seg.b.x)/2+seg.a.nx,mz=(seg.a.z+seg.b.z)/2+seg.a.nz;
  assert.equal(hidden.contact(mx,mz),0);assert.equal(hidden.ready(mx,mz),false);assert(hidden.stats().hiddenChunks>0);
  const shown=createNeighborhoodCurbs(roads,world,{route,markings,onAdd:()=>({})});shown.prime(p);
  assert.equal(shown.contact(mx,mz),CURB_HEIGHT);assert.equal(shown.ready(mx,mz),true);
});

test('stone and contact come from one record, drawn exactly like the route curb mesh',()=>{
  const chunk=region.find(c=>c.segments.length>40);
  const g=chunk.geometry();assert.equal(g.vertexCount,chunk.segments.length*12);
  chunk.segments.forEach((seg,i)=>{
    const {a,b,len}=seg,at=(f,o)=>[a.x+(b.x-a.x)*f+a.nx*o,a.z+(b.z-a.z)*f+a.nz*o];
    assert.deepEqual([g.positions[(i*12+2)*3],g.positions[(i*12+2)*3+1]],[Math.fround(a.x),Math.fround(a.y+CURB_HEIGHT)]);
    if(len>.5){
      assert.equal(segmentHeight(seg,...at(.5,CURB_WIDTH/2)),CURB_HEIGHT);
      assert.equal(segmentHeight(seg,...at(.5,-.2)),0);assert.equal(segmentHeight(seg,...at(.5,CURB_WIDTH+.2)),0);
    }
  });
  // roadside.js curbMesh, with three.js colours, gives the same arrays for the route.
  const top=new T.Color(CURB_COLORS.top),side=new T.Color(CURB_COLORS.side),seam=new T.Color(CURB_COLORS.seam),pos=[],col=[],idx=[];
  for(let i=0;i<curbs.segments.length;i++){
    const {a,b,width}=curbs.segments[i],start=pos.length/3;
    for(const p of [a,b])for(const [out,rise,c] of [[0,0,side],[0,CURB_HEIGHT,side],[0,CURB_HEIGHT,top],[width,CURB_HEIGHT,i%6?top:seam],[width,CURB_HEIGHT,side],[width,0,side]]){
      pos.push(p.x+out*p.nx,(out?p.outerY:p.y)+rise,p.z+out*p.nz);col.push(c.r,c.g,c.b);
    }
    for(const j of [0,2,4])idx.push(start+j,start+j+6,start+j+1,start+j+1,start+j+6,start+j+7);
  }
  const mine=curbGeometry(curbs.segments);
  assert.deepEqual(mine.positions,new Float32Array(pos));assert.deepEqual(mine.colors,new Float32Array(col));assert.deepEqual([...mine.indices],idx);
});

test('edges across chunk borders split once, join exactly, and a reversed record draws the same stone',()=>{
  const byEdge=new Map();
  for(const seg of regionSegments){if(!byEdge.has(seg.edge))byEdge.set(seg.edge,[]);byEdge.get(seg.edge).push(seg);}
  let crossing=0;
  for(const [id,list] of byEdge){
    const keys=list.map(segKey);assert.equal(new Set(keys).size,keys.length,'no strip is in two chunks: '+id);
    const chunks=new Set(list.map(s=>s.chunk));
    if(chunks.size<2)continue;
    const byK=new Map(list.map(s=>[s.side+'/'+s.k,s]));
    for(const s of list){
      const next=byK.get(s.side+'/'+(s.k+1));
      if(next&&next.chunk!==s.chunk){crossing++;assert.deepEqual(next.a,s.b,'strips meet exactly across a chunk border');}
    }
  }
  assert(crossing>500,'many strips continue across chunk borders ('+crossing+')');
  // Reverse one long street in the source data: the same strips come back.
  const [id,list]=[...byEdge].find(([id,l])=>new Set(l.map(s=>s.chunk)).size>=3);
  const e=edgeById.get(id),flipped={...roads,edges:roads.edges.map(r=>r.id===id?{...r,a:r.b,b:r.a,points:r.points.slice().reverse()}:r)};
  const other=createNeighborhoodCurbs(flipped,world,{route,markings});
  const again=[...new Set(list.map(s=>s.chunk))].flatMap(k=>{const [cx,cz]=k.split(',').map(Number);return other.inspectChunk(cx,cz).segments.filter(s=>s.edge===id);});
  assert.equal(hash(again.sort((p,q)=>segKey(p)<segKey(q)?-1:1)),hash(list.slice().sort((p,q)=>segKey(p)<segKey(q)?-1:1)),e.name+' reversed');
});

test('strips stay off other pavement, junction mouths, buildings, water, motorways and pedestrian streets',()=>{
  assert(regionSegments.length>50000);
  const bad=new Set(roads.edges.filter(e=>e.pedestrian||e.gradeSeparated||e.bridge||['alley','freeway','ramp'].includes(e.kind)||routeIds.has(e.id)).map(e=>e.id));
  assert.equal(regionSegments.filter(s=>bad.has(s.edge)).length,0);
  // An independent pavement index from roads.json: every edge as capsules of its half-width.
  const grid=new Map(),C=24,put=(k,v)=>(grid.get(k)??grid.set(k,[]).get(k)).push(v);
  for(const e of roads.edges)for(let i=1;i<e.points.length;i++){
    const [ax,az]=e.points[i-1],[bx,bz]=e.points[i],r=e.widthM/2+1;
    for(let x=Math.floor((Math.min(ax,bx)-r)/C);x<=Math.floor((Math.max(ax,bx)+r)/C);x++)for(let z=Math.floor((Math.min(az,bz)-r)/C);z<=Math.floor((Math.max(az,bz)+r)/C);z++)put(x+','+z,[e.id,ax,az,bx,bz,e.widthM/2]);
  }
  const paved=(x,z,own)=>(grid.get(Math.floor(x/C)+','+Math.floor(z/C))??[]).some(([id,ax,az,bx,bz,hw])=>{
    if(id===own)return false;const dx=bx-ax,dz=bz-az,t=clamp(((x-ax)*dx+(z-az)*dz)/(dx*dx+dz*dz||1),0,1);
    return (x-ax-dx*t)**2+(z-az-dz*t)**2<hw*hw;
  });
  // (a corrected junction's own record has no ring: its patch pieces carry it, embarcadero/street-detail.mjs)
  const rings=markings.junctions.filter(j=>j.ring.length>=6).map(j=>{const p=[];for(let i=0;i<j.ring.length;i+=2)p.push([j.ring[i]+j.x,j.ring[i+1]+j.z]);return p;});
  const ringAt=new Map();rings.forEach(p=>{const k=Math.floor(p[0][0]/64)+','+Math.floor(p[0][1]/64);(ringAt.get(k)??ringAt.set(k,[]).get(k)).push(p);});
  const inRing=(x,z)=>{for(let i=-1;i<=1;i++)for(let j=-1;j<=1;j++)for(const p of ringAt.get((Math.floor(x/64)+i)+','+(Math.floor(z/64)+j))??[])if(pointInPolygon(x,z,p))return true;return false;};
  let points=0;
  const underWall=new Set();
  for(const seg of regionSegments){
    const base=Math.min(seg.a.y,seg.b.y)-.225,buildings=nearbyBuildings(world,(seg.a.x+seg.b.x)/2,(seg.a.z+seg.b.z)/2,8).filter(b=>blocksBand(b,base,base+2.2));
    for(const f of [0,.25,.5,.75,1])for(const o of [.05,WALL_ROOM_M-.05,CURB_WIDTH/2,CURB_WIDTH-.05]){
      const x=seg.a.x+(seg.b.x-seg.a.x)*f+(seg.a.nx+(seg.b.nx-seg.a.nx)*f)*o,z=seg.a.z+(seg.b.z-seg.a.z)*f+(seg.a.nz+(seg.b.nz-seg.a.nz)*f)*o;
      points++;
      assert(!paved(x,z,seg.edge),'strip on another street at '+segKey(seg));
      assert(!inRing(x,z),'strip in a junction patch at '+segKey(seg));
      assert(!groundWater(world,x,z),'strip over water at '+segKey(seg));
      // The back of a strip may run under a wall that stands close to the curb; the curb side stays clear.
      const inside=buildings.some(b=>pointInPolygon(x,z,b.footprint));
      if(o<WALL_ROOM_M)assert(!inside,'curb inside a building at '+segKey(seg));else if(inside)underWall.add(seg);
    }
  }
  assert(points>regionSegments.length*19);
  assert(underWall.size>1000,'walls close to the curb keep their sidewalk ('+underWall.size+')');
  // Crosswalk mouths: at every painted junction leg, the street's strips start past the crosswalk and the patch.
  for(const j of markings.junctions)for(const l of j.legs){
    const info=audit.edge(l[0]);if(!info?.eligible)continue;
    const reach=Math.max(l[6],l[9]);
    assert((info.start===j.id?info.t0:info.t1)>=reach,'mouth of '+l[0]+' at '+j.id);
  }
  const r=audit.report();
  assert.equal(r.eligible+Object.values(r.excluded).reduce((a,b)=>a+b,0),r.edges);
  assert.equal(r.excluded.route,routeIds.size);assert(r.excluded.pedestrian>=170&&r.excluded.gradeSeparated>=110);
});

test('the citywide junction paint after the start: the same curbs as with all of it from the beginning',()=>{
  const some={...markings,junctions:markings.junctions.filter((_,i)=>i%3===0)};
  const hood=createNeighborhoodCurbs(roads,world,{route,markings:some});
  const plain=()=>JSON.stringify(hood.report());
  assert.notEqual(plain(),JSON.stringify(audit.report()),'two thirds of the junctions are missing');
  hood.refreshMarkings(markings);
  const want=audit.report(),got=hood.report();
  assert.deepEqual({...got,indexMs:0},{...want,indexMs:0});
  for(const c of region.filter((_,i)=>i%9===0)){const again=hood.inspectChunk(c.cx,c.cz);assert.equal(hash(again.segments),hash(c.segments),c.cx+','+c.cz);}
});

test('defaults keep the guard inside the cab reach and the index cheap',()=>{
  const wheelReach=Math.max(...wheelOffsets.map(([r,b])=>Math.hypot(r,b)))+CAR.speedCap*DT+.21;
  assert(NEIGHBORHOOD_DEFAULTS.guardM>wheelReach+CURB_REACH_M);
  assert(NEIGHBORHOOD_DEFAULTS.loadM>NEIGHBORHOOD_DEFAULTS.guardM&&NEIGHBORHOOD_DEFAULTS.unloadM>NEIGHBORHOOD_DEFAULTS.loadM&&NEIGHBORHOOD_DEFAULTS.behindUnloadM>NEIGHBORHOOD_DEFAULTS.behindLoadM);
  assert(audit.stats().indexMs<1500,'index '+audit.stats().indexMs.toFixed(0)+' ms');
  const sizes=region.map(c=>c.segments.length);
  assert(Math.max(...sizes)<200,'a chunk holds at most '+Math.max(...sizes)+' strips');
});

test('open sidewalk ends get one drawn ramp each, joined strips none, and contact is untouched',()=>{
  const p=(x)=>({x,z:0,nx:0,nz:1,y:x*.1,outerY:x*.1,s:x});
  const strip=(x0,x1)=>({a:p(x0),b:p(x1),dx:x1-x0,dz:0,len:x1-x0,width:2,edge:'e'});
  const segments=[strip(0,2),strip(2,4)],all=withEndRamps(segments);
  assert.equal(all.length,4);
  assert.deepEqual(all.slice(0,2),segments);
  assert.deepEqual(all.slice(2).map(r=>r.drop),['a','b']);
  assert.ok(Math.abs(all[2].a.x+RAMP_M)<1e-9&&Math.abs(all[3].b.x-4-RAMP_M)<1e-9);
  const {positions}=curbGeometry(all);
  // The far end of the last ramp lies in the ground (y follows the street's slope), its near end a curb high.
  const y=(i)=>positions[i*3+1],last=3*12;
  assert.ok(y(last+6+2)<(4+RAMP_M)*.1);
  assert.ok(Math.abs(y(last+2)-(.4+CURB_HEIGHT))<1e-6);
  assert.equal(withEndRamps(segments,()=>true),segments);
});
