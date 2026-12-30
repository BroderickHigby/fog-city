import {trimJunctionCurbs} from '../embarcadero/curbs.mjs';
// Scoped checks for the F line streetcars: route and stop alignment, the drawn median,
// tangent, grade and doors, a deterministic service cycle, heavy rail-bound contact physics,
// braking for vehicles on the rails, and no overlap with the cab's guide lane or traffic.
//   node --test waterfront/streetcar/streetcar.spec-node.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {prepareWorld} from '../world.mjs';
import {makeCurbs,CURB_WIDTH} from '../curbs.mjs';
import {createNeighborhoodCurbs} from '../neighborhood-curbs.mjs';
import {prepareStreetDetail} from '../world.mjs';
import {makeIntersections} from '../intersections.mjs';
import {createTraffic} from '../traffic.mjs';
import {advanceCab} from '../journey.mjs';
import {propsFromStreetDetail,propIndex,propsNear} from '../../src/sim/props.ts';
import {meshGroundHeight,circleBlockedBand,groundWater} from '../../src/sim/world.ts';
import {makeCar,CAR} from '../../src/sim/car.ts';
import {DT} from '../../src/sim/contract.ts';
import {LAYOUT,SPEC,SERVICE} from './layout.mjs';
import {buildAlignment,pathAt,frameLocal} from './alignment.mjs';
import {initialState,stepStreetcars,carPose,vehicleBox,personBox,nearbyBodies,CAB_KEY} from './service.mjs';
import {boxesOverlap,clearAhead,impactBody,footprintCircles,FOOTPRINT} from './physics.mjs';
import {buildTrackGeometry,TRACK_RGB} from './track-view.js';
import {BLOCK,paveTrackway} from './cobbles.mjs';
import {islandContact} from './index.js';
import {bellsOf} from './bell.mjs';

const read=f=>fs.readFileSync(new URL('../../public/tiles/sf/'+f,import.meta.url));
const file=n=>JSON.parse(read(n+'.json'));
const {route,world,roads}=prepareWorld(read('world.colliders.bin'),file('roads'),file('boundary'));
const {furniture,markings,signs}=prepareStreetDetail({furniture:file('street-furniture'),markings:file('street-markings'),signs:file('street-signs')});
const trees=file('street-trees');
world.props=propsFromStreetDetail({furniture,trees,signs});propIndex(world);
const muni=file('muni');
const ground=(x,z)=>meshGroundHeight(world,x,z);
const al=buildAlignment(roads,muni,ground);
// Every drawn curb strip near the block: the route's own and the streamed side-street strips.
const routeCurbs=trimJunctionCurbs(makeCurbs(route,roads,world),{roads,world}),segments=[...routeCurbs.segments];
const side=createNeighborhoodCurbs(roads,world,{route,markings,onAdd(chunk){segments.push(...chunk.segments);return chunk;},onRemove(){}});
for(let a=LAYOUT.south-30;a<=LAYOUT.north+30;a+=16)for(const d of [-30,-14,0]){const p=al.frameWorld(a,d);side.prime({x:p.x,z:p.z,heading:0,speed:0});}
const contact=side.contactWith(routeCurbs.contact);
/** True inside the drawn stone of any curb strip (no contact bevel). */
function onStone(x,z){
  for(const seg of segments){
    const {a,b,dx,dz,len}=seg;
    if(Math.abs(x-a.x)>8||Math.abs(z-a.z)>8)continue;
    const along=((x-a.x)*dx+(z-a.z)*dz)/(len*len);
    if(along<0||along>1)continue;
    const nx=a.nx+(b.nx-a.nx)*along,nz=a.nz+(b.nz-a.nz)*along;
    const across=(x-a.x-dx*along)*nx+(z-a.z-dz*along)*nz;
    if(across>=0&&across<=CURB_WIDTH)return true;
  }
  return false;
}
const legs=Object.values(al.legs);
const HALF=SPEC.car.length/2,HW=SPEC.car.width/2;
const cabBox=c=>({x:c.x,z:c.z,heading:c.heading,hl:CAR.halfLength,hw:CAR.halfWidth});
function run(state,ticks,input=()=>({}),each=()=>{}){
  let s=state;
  for(let t=0;t<ticks;t++){const prev=s;s=stepStreetcars(al,s,input(s,t));each(s,prev,t);}
  return s;
}

test('tracks follow the SFMTA F line and stops in the northbound Embarcadero median',()=>{
  assert.equal(route.streets[0].id,LAYOUT.edge,'the reference edge is the first street of the drive');
  for(let a=LAYOUT.south;a<=LAYOUT.north;a+=10){
    const p=al.frameWorld(a,0),r=route.nearest(p.x,p.z);
    assert.ok(Math.abs(r.s-a)<.5&&r.dist<.3,`frame a=${a} is route metre ${r.s.toFixed(2)}`);
  }
  assert.equal(+(LAYOUT.nb-LAYOUT.sb).toFixed(3),SPEC.trackCentres);
  assert.equal(SPEC.gauge,1.435);
  // Right-hand running: the northbound track is the one beside the northbound carriageway.
  assert.ok(LAYOUT.nb>LAYOUT.sb&&LAYOUT.nb<-9.7);
  // Every track centre stays within 7 m of the SFMTA F route line (muni.json F-in = F-out here).
  const F=muni.routes.find(r=>r.id==='F-in').paths[0];
  const toLine=(x,z)=>{let best=Infinity;for(let i=1;i<F.length;i++){const [ax,az]=F[i-1],[bx,bz]=F[i],dx=bx-ax,dz=bz-az,l2=dx*dx+dz*dz,t=Math.max(0,Math.min(1,((x-ax)*dx+(z-az)*dz)/l2));best=Math.min(best,Math.hypot(ax+t*dx-x,az+t*dz-z));}return best;};
  for(const track of al.tracks)for(let s=0;s<=track.path.length;s+=2){const q=pathAt(track.path,s);assert.ok(toLine(q.x,q.z)<7,`${track.id} at a=${q.a.toFixed(1)} is ${toLine(q.x,q.z).toFixed(2)} m from the F line`);}
  // Outbound runs the same Embarcadero segment in front of the Ferry Building, reversed.
  const out=muni.routes.find(r=>r.id==='F-out').paths[0],key=p=>p.join(',');
  const i=F.findIndex(p=>key(p)==='57.43,137.96'),j=out.findIndex(p=>key(p)==='57.43,137.96');
  assert.ok(i>0&&j>0&&key(F[i+1])===key(out[j-1]),'F-in continues north where F-out arrives from');
  // Terminals sit at the real stops; every stop serves both directions of the F.
  for(const [name,limit] of [['south',15],['north',3]]){
    const t=al.stops[name];assert.ok(t.source.length>0,name+' stop is in muni.json');
    for(const stop of t.source){
      assert.ok(stop.routes.includes('F-in')&&stop.routes.includes('F-out'));
      assert.ok(Math.abs(stop.a-t.a)<=limit,`${name} terminal ${t.a} vs ${stop.id} at ${stop.a.toFixed(1)}`);
    }
  }
  // Direction: the northbound leg leaves the Ferry Building heading north with the drive.
  const nb=al.legs.nb,start=pathAt(nb.path,nb.s0+5),guide=route.at(LAYOUT.terminals.south.a);
  assert.ok(Math.abs(Math.atan2(Math.sin(start.heading-guide.heading),Math.cos(start.heading-guide.heading)))<.05);
  assert.ok(start.a>LAYOUT.terminals.south.a&&pathAt(al.legs.sb.path,al.legs.sb.s0+5).a<LAYOUT.terminals.north.a);
  assert.equal(nb.destination,'Washington St');assert.equal(al.legs.sb.destination,'Ferry Building');
});

test('rails, wheels and the car body stay on the drawn median, clear of curbs, roads, buildings and props',()=>{
  const roadSegs=[];
  for(const e of roads.edges){if(!e.points.some(([x,z])=>Math.hypot(x+40,z-30)<420))continue;for(let i=1;i<e.points.length;i++)roadSegs.push([...e.points[i-1],...e.points[i],e.widthM/2,e.id]);}
  const onRoad=(x,z,r=0)=>roadSegs.find(([ax,az,bx,bz,hw])=>{const dx=bx-ax,dz=bz-az,l2=dx*dx+dz*dz,t=l2?Math.max(0,Math.min(1,((x-ax)*dx+(z-az)*dz)/l2)):0;return Math.hypot(ax+t*dx-x,az+t*dz-z)<hw+r;});
  const G=SPEC.gauge/2;
  for(const track of al.tracks)for(let s=0;s<=track.path.length;s+=.5){
    const q=pathAt(track.path,s);
    for(const o of [-.95,-G,G,.95]){
      const x=q.x-q.tz*o,z=q.z+q.tx*o;
      assert.equal(contact(x,z),0,`${track.id} wheel line ${o} at a=${q.a.toFixed(1)} meets a curb`);
      assert.ok(!onRoad(x,z),`${track.id} at a=${q.a.toFixed(1)} is on road pavement`);
      assert.ok(!groundWater(world,x,z));
    }
  }
  for(const leg of legs)for(let s=HALF;s<=leg.path.length-HALF;s+=.5){
    const p=carPose({...al,legs:{x:leg}},{leg:'x',s}),y=p.y;
    for(const c of footprintCircles(p,null)){
      assert.ok(!circleBlockedBand(world,c.x,c.z,c.r,y+.3,y+3.1),`${leg.id} body meets a building at s=${s}`);
      assert.equal(propsNear(world,c.x,c.z,c.r+.25).length,0,`${leg.id} body meets a street prop at s=${s}`);
    }
    for(const along of [-HALF+.3,-3,0,3,HALF-.3])for(const o of [-HW,HW]){
      const x=p.x+p.tx*along-p.tz*o,z=p.z+p.tz*along+p.tx*o;
      assert.ok(!onStone(x,z),`${leg.id} body edge over curb stone at s=${s.toFixed(1)}`);
      assert.ok(!onRoad(x,z,.6),`${leg.id} body within 0.6 m of a carriageway at s=${s.toFixed(1)}`);
    }
  }
  // Junction paint patches (asphalt over each node) stay outside the trackway slab.
  const slab=[];for(let a=LAYOUT.south;a<=LAYOUT.north;a+=1)for(const d of [LAYOUT.nb+1.45,LAYOUT.sb-1.62,(LAYOUT.nb+LAYOUT.sb)/2])slab.push(al.frameWorld(a,d));
  for(const j of markings.junctions){
    if(Math.hypot(j.x-(-40),j.z-30)>400)continue;
    const ring=[];for(let i=0;i<j.ring.length;i+=2)ring.push([j.x+j.ring[i],j.z+j.ring[i+1]]);
    const inside=(x,z)=>{let c=false;for(let i=0,k=ring.length-1;i<ring.length;k=i++){const [xi,zi]=ring[i],[xk,zk]=ring[k];if((zi>z)!==(zk>z)&&x<(xk-xi)*(z-zi)/(zk-zi)+xi)c=!c;}return c;};
    for(const p of slab)assert.ok(!inside(p.x,p.z),`slab meets junction ${j.id}`);
  }
  // Overhead poles: outside every carriageway and curb strip, clear of trees and of the cars.
  for(const pole of al.poles){
    assert.ok(!onRoad(pole.x,pole.z,.5),`pole at a=${pole.a} is within 0.5 m of a carriageway`);
    assert.equal(contact(pole.x,pole.z),0);
    assert.ok(pole.d<LAYOUT.sb-HW-1.2,`pole at a=${pole.a} is ${(LAYOUT.sb-pole.d).toFixed(2)} m from the track`);
    for(const t of trees.trees)assert.ok(Math.hypot(t[1]-pole.x,t[2]-pole.z)>3.5,`pole at a=${pole.a} is in tree ${t[0]}`);
  }
});

test('smooth tangents, gentle grade, and rails, wheels and slab all at the drawn rail height',()=>{
  for(const leg of legs){
    const p=leg.path;let worst=Infinity;
    for(let s=2;s<p.length-2;s+=.5){
      const a=pathAt(p,s-1),b=pathAt(p,s+1),turn=Math.abs(Math.atan2(Math.sin(b.heading-a.heading),Math.cos(b.heading-a.heading)));
      worst=Math.min(worst,turn>1e-9?2/turn:Infinity);
    }
    assert.ok(worst>=35,`${leg.id} minimum radius ${worst.toFixed(1)} m`);
  }
  for(const track of al.tracks){
    let prev=null;
    for(let s=0;s<=track.path.length;s+=1){
      const q=pathAt(track.path,s),y=al.railTop(q.a,q.d);
      assert.ok(Math.abs(y-(ground(q.x,q.z)+SPEC.railLift))<.06,`${track.id} rail at a=${q.a.toFixed(1)} is ${(y-ground(q.x,q.z)).toFixed(3)} above the ground`);
      if(prev)assert.ok(Math.abs(y-prev)<=.03+1e-9,`${track.id} grade over 3 % at a=${q.a.toFixed(1)}`);
      prev=y;
    }
  }
  // Drawn rail heads are exactly 3 mm above railTop; the car's trucks stand on railTop.
  const geo=buildTrackGeometry(al,ground),pos=geo.p,col=geo.c,rail=TRACK_RGB.rail;
  let rails=0;
  for(let i=0;i<pos.length;i+=3){
    if(Math.abs(col[i]-rail[0])>1e-6||Math.abs(col[i+1]-rail[1])>1e-6)continue;
    const l=frameLocal(al.ref,pos[i],pos[i+2]);
    assert.ok(Math.abs(pos[i+1]-(al.railTop(l.a,l.d)+.003))<.003,`rail vertex ${(pos[i+1]-al.railTop(l.a,l.d)).toFixed(4)}`);
    rails++;
  }
  assert.ok(rails>2000);
  const car={leg:'nb',s:al.legs.nb.s0+40},pose=carPose(al,car);
  assert.ok(Math.abs(pose.front.y-al.railTop(pathAt(al.legs.nb.path,car.s+SPEC.car.truckCentres/2).a,LAYOUT.nb))<1e-9);
  assert.ok(Math.abs(Math.tan(pose.pitch)*SPEC.car.truckCentres-(pose.front.y-pose.rear.y))<1e-3);
});

test('a deterministic service: a car leaves northbound in the first seconds, terminals alternate, doors open only at platforms',()=>{
  const ticks=Math.round(480/DT);
  const record=()=>{const out=[];run(initialState(al),ticks,undefined,(s)=>{if(s.tick%600===0)out.push(JSON.stringify(s));});return out;};
  assert.deepEqual(record(),record(),'two runs give identical states');
  const departures={nb:[],sb:[]},arrivals=[];let leftNorth=null,fast=null,maxStep=0;
  run(initialState(al),ticks,undefined,(s,prev)=>{
    s.cars.forEach((c,i)=>{
      const o=prev.cars[i],p=carPose(al,c),q=carPose(al,o);
      maxStep=Math.max(maxStep,Math.hypot(p.x-q.x,p.z-q.z));
      if(o.mode==='dwell'&&c.mode==='run')departures[c.leg].push(s.tick*DT);
      if(o.leg!==c.leg){arrivals.push(c.id);assert.ok(Math.abs(o.v)<.25&&c.v===0,'a car changes ends only when it has stopped at the platform');assert.equal(c.door,0);}
      if(c.door>0){assert.equal(c.mode,'dwell');assert.equal(c.v,0,'never moves with doors open');}
      if(c.leg==='nb'&&c.mode==='run'&&leftNorth===null)leftNorth=s.tick*DT;
      if(c.leg==='nb'&&c.v>8&&fast===null){fast=s.tick*DT;const g=route.at(pathAt(al.legs.nb.path,c.s).a);assert.ok(Math.cos(p.heading-g.heading)>.98,'moving with the drive');}
    });
    const [a,b]=s.cars.map(c=>{const p=carPose(al,c);return {x:p.x,z:p.z,heading:p.heading,hl:HALF,hw:HW};});
    assert.ok(!boxesOverlap(a,b,.2),'cars never touch');
  });
  assert.ok(leftNorth!==null&&leftNorth<10,`first northbound departure at ${leftNorth} s`);
  assert.ok(fast!==null&&fast<30,`northbound at speed after ${fast} s`);
  assert.ok(maxStep<=SERVICE.lineSpeed*DT*1.02+.005,`largest move in one tick ${maxStep.toFixed(4)} m: no teleport`);
  for(const leg of ['nb','sb']){
    const t=departures[leg];assert.ok(t.length>=8,leg+' departures '+t.length);
    for(let i=1;i<t.length;i++)assert.ok(t[i]-t[i-1]>40&&t[i]-t[i-1]<70,`${leg} headway ${(t[i]-t[i-1]).toFixed(1)} s`);
  }
  assert.ok(arrivals.length>=16);
  // Doors open on the platform side: the right of the departure, onto the median curb strip
  // at the Ferry Building and onto the boarding island at Washington St.
  for(const [leg,check] of [['nb',(x,z)=>contact(x,z)>.1],['sb',(x,z)=>islandContact(al,x,z)>.1]]){
    const p=carPose(al,{leg,s:al.legs[leg].s0});
    for(const along of [-4.7,0]){const x=p.x+p.tx*along-p.tz*(HW+.5),z=p.z+p.tz*along+p.tx*(HW+.5);assert.ok(check(x,z),leg+' platform beside the right-hand doors');}
  }
});

test('heavy rail-bound contact: equal and opposite impulse along the rails, none across them',()=>{
  const body0=impactBody('pcc-1',carPose(al,{leg:'nb',s:120}),0);
  assert.ok(body0.mass>=19000&&body0.mass<=21000);
  // Muni's double-ended PCC body: 50 ft 5 in by 9 ft (15.37 m by 2.74 m).
  assert.equal(body0.box.hl,15.37/2);assert.equal(body0.box.hw,2.74/2);
  const circles=footprintCircles(carPose(al,{leg:'nb',s:120}),body0);
  assert.equal(circles.length,FOOTPRINT.circles);
  const reach=Math.max(...circles.map(c=>Math.hypot(c.x-body0.x,c.z-body0.z)+c.r));
  assert.ok(Math.abs(reach-HALF)<1e-6,'circles cover the whole length');
  // A standing car: the cab runs into its rear at 12 m/s, then into its side at 8 m/s.
  const standing=s=>({version:1,tick:0,cars:[{...initialState(al).cars[0],s,timer:1e9}]});
  for(const [name,offset,turn,speed] of [['rear',-HALF-3.2,0,12],['side',4,Math.PI/2,8]]){
    let state=standing(120);
    const p=carPose(al,state.cars[0]);
    const h=p.heading+turn,start=name==='rear'?{x:p.x+p.tx*offset,z:p.z+p.tz*offset}:{x:p.x-p.tz*offset,z:p.z+p.tx*offset};
    let cab=makeCar(start.x,start.z,name==='rear'?h:h+Math.PI,ground(start.x,start.z));cab.speed=speed;
    let hit=null,cabBefore=null;
    for(let t=0;t<120&&!hit;t++){
      const near=nearbyBodies(al,state,cab),contacts=[],before=cab;
      cab=advanceCab(world,cab,{throttle:0,brake:0,steer:0,actions:0},near.circles,contacts,1);
      state=stepStreetcars(al,state,{contacts,bodies:near.bodies,vehicles:[vehicleBox(CAB_KEY,cab)]});
      if(contacts.length){hit=contacts[0];cabBefore=before;}
    }
    assert.ok(hit,name+' contact happened');
    const car=state.cars[0],tx=p.tx,tz=p.tz;
    const vel=c=>[Math.sin(c.heading)*c.speed+Math.cos(c.heading)*c.lateral,-Math.cos(c.heading)*c.speed+Math.sin(c.heading)*c.lateral];
    const [bx,bz]=vel(cabBefore),[ax,az]=vel(cab);
    const cabAlong=CAR.mass*((ax-bx)*tx+(az-bz)*tz),carAlong=body0.mass*(car.lastImpact.along);
    if(name==='rear'){
      assert.ok(car.lastImpact.along>.5,'the streetcar is shoved forward '+car.lastImpact.along.toFixed(3));
      assert.ok(Math.abs(cabAlong+carAlong)<.08*Math.abs(carAlong),`momentum along the rails: cab ${cabAlong.toFixed(0)}, streetcar ${carAlong.toFixed(0)}`);
    }else{
      assert.ok(Math.abs(car.lastImpact.across)>.3,'the side blow is large across the rails '+car.lastImpact.across.toFixed(3));
      assert.ok(Math.abs(car.lastImpact.along)<.5*Math.abs(car.lastImpact.across),'only friction acts along the rails');
      const moved=carPose(al,car);
      assert.ok(Math.abs((moved.x-p.x)*-p.tz+(moved.z-p.z)*p.tx)<1e-9,'the rails take the sideways impulse');
    }
  }
  // A moving car that cannot stop in time shoves a parked cab instead of passing through it.
  let state={version:1,tick:0,cars:[{...initialState(al).cars[0],mode:'run',phase:null,door:0,s:100,v:8}]};
  const p0=carPose(al,state.cars[0]),ahead={x:p0.x+p0.tx*(HALF+2.2+4),z:p0.z+p0.tz*(HALF+2.2+4)};
  let cab=makeCar(ahead.x,ahead.z,p0.heading,ground(ahead.x,ahead.z));
  let deepest=0,pushed=0;
  for(let t=0;t<400;t++){
    const near=nearbyBodies(al,state,cab),contacts=[];
    cab=advanceCab(world,cab,{throttle:0,brake:1,steer:0,actions:0},near.circles,contacts,1);
    state=stepStreetcars(al,state,{contacts,bodies:near.bodies,vehicles:[vehicleBox(CAB_KEY,cab)]});
    const p=carPose(al,state.cars[0]),gap=clearAhead(al.legs.nb.path,state.cars[0].s,cabBox(cab),0,{margin:0});
    if(gap===0){for(let d=0;d<=.6;d+=.01)if(!boxesOverlap({x:p.x-p.tx*d,z:p.z-p.tz*d,heading:p.heading,hl:HALF,hw:HW},cabBox(cab))){deepest=Math.max(deepest,d);break;}}
    pushed=Math.max(pushed,Math.hypot(cab.x-ahead.x,cab.z-ahead.z));
  }
  assert.ok(deepest<=.3,`overlap with the cab never exceeds ${deepest.toFixed(3)} m`);
  assert.ok(pushed>.3,'the cab is shoved '+pushed.toFixed(2)+' m');
  assert.equal(state.cars[0].v,0);
  const front=pathAt(al.legs.nb.path,state.cars[0].s+HALF),rel=(cab.x-front.x)*front.tx+(cab.z-front.z)*front.tz;
  assert.ok(rel>CAR.halfLength-.3,'the cab is still ahead of the streetcar');
});

test('brakes and waits for a vehicle actually on the rails ahead, ignores one beside them',()=>{
  const nb=al.legs.nb.path;
  const parked=s=>{const q=pathAt(nb,s);return {key:CAB_KEY,x:q.x,z:q.z,heading:q.heading,hl:CAR.halfLength,hw:CAR.halfWidth,vx:0,vz:0};};
  for(const [where,s] of [['straight',150],['crossover',al.legs.nb.crossover[0]+13]]){
    const block=parked(s);
    let held=0,state=initialState(al);
    state=run(state,Math.round(70/DT),()=>({vehicles:[block]}),st=>{if(st.cars[0].hold&&st.cars[0].v===0&&st.cars[0].mode==='run')held++;});
    const c=state.cars[0];
    assert.equal(c.v,0,where+': stopped');
    assert.ok(held>60*20,where+': waited '+(held*DT).toFixed(1)+' s');
    const gap=clearAhead(nb,c.s,block,40,{margin:0});
    // On the straight it stops the stand-off short of the cab. A cab on the crossover also
    // fouls the southbound track, so the other car cannot leave the terminal and the
    // interlocking holds this car further back, at the crossover entry.
    if(where==='straight'){assert.equal(c.hold,'vehicle');assert.ok(gap>=SERVICE.standoff-.3&&gap<SERVICE.standoff+.6,`${where}: stood ${gap.toFixed(2)} m short`);}
    else{
      assert.equal(c.hold,'interlocking');assert.ok(gap>=SERVICE.standoff,`${where}: stood ${gap.toFixed(2)} m short`);
      const other=state.cars[1],g2=clearAhead(al.legs.sb.path,other.s,block,40,{margin:0});
      assert.ok(other.v===0&&other.hold==='vehicle'&&g2>=SERVICE.standoff-.3,'the other car pulls up short of the cab '+g2.toFixed(2));
    }
    state=run(state,Math.round(60/DT));
    assert.ok(state.cars[0].trip>=1,where+': continued once the rails cleared');
  }
  // Beside the rails, stopped in the northbound carriageway's left lane: no braking.
  const g=route.at(235,-4.6),lane={key:CAB_KEY,x:g.x,z:g.z,heading:g.heading,hl:CAR.halfLength,hw:CAR.halfWidth,vx:0,vz:0};
  let top=0;
  run(initialState(al),Math.round(30/DT),()=>({vehicles:[lane]}),st=>{top=Math.max(top,st.cars[0].v);assert.notEqual(st.cars[0].hold,'vehicle');});
  assert.ok(top>SERVICE.lineSpeed-.01,'reaches line speed past a cab in the next lane');
});

test('never overlaps the cab guide lane or a traffic path',()=>{
  const poses=[];
  for(const leg of legs)for(let s=HALF;s<=leg.path.length-HALF;s+=.5){const p=carPose({...al,legs:{x:leg}},{leg:'x',s});poses.push({x:p.x,z:p.z,heading:p.heading,hl:HALF+.3,hw:HW+.3});}
  for(let s=0;s<=470;s+=.5){
    const g=route.at(s,route.lane(s)),box={x:g.x,z:g.z,heading:g.heading,hl:CAR.halfLength+.5,hw:CAR.halfWidth+.6};
    for(const p of poses){if(Math.abs(p.x-g.x)>12||Math.abs(p.z-g.z)>12)continue;assert.ok(!boxesOverlap(p,box),`guide lane at route metre ${s} meets the streetcar envelope`);}
  }
  const intersections=makeIntersections(roads,file('signals'),markings,furniture);
  const traffic=createTraffic(world,route,roads,intersections);
  const lo=LAYOUT.south-HALF,hi=LAYOUT.north+HALF,dmin=LAYOUT.sb-HW-1.5,dmax=LAYOUT.nb+HW+1.5;
  let checked=0;
  for(const v of traffic.vehicles){
    for(let s=0;s<=v.path.length;s+=1){
      const q=v.path.at(s,v.path.lane(s));
      if(Math.hypot(q.x-(-40),q.z-30)>320)continue;
      const l=frameLocal(al.ref,q.x,q.z);checked++;
      assert.ok(!(l.a>lo&&l.a<hi&&l.d>dmin-v.model.dimensions.halfWidth&&l.d<dmax+v.model.dimensions.halfWidth),`${v.id} (${v.kind}) path crosses the tracks at a=${l.a.toFixed(1)} d=${l.d.toFixed(1)}`);
    }
  }
  assert.ok(checked>100,'traffic paths near the block were checked');
});

test('paving stones lie on the trackway slab only, and follow the rails without a jump',()=>{
  const b=buildTrackGeometry(al,ground),slab=TRACK_RGB.slab;
  let paved=0;
  for(let v=0;v<b.lane.length/2;v++){
    const isSlab=[0,1,2].every(k=>Math.abs(b.c[v*3+k]-slab[k])<1e-6);
    assert.equal(b.lane[v*2]<-1,isSlab,`vertex ${v}`);
    if(!isSlab)continue;
    paved++;
    const l=frameLocal(al.ref,b.p[v*3],b.p[v*3+2]);
    assert.ok(Math.abs(l.d-b.lane[v*2])<.05&&Math.abs(l.a-b.lane[v*2+1])<.3,`vertex ${v}: ${l.a.toFixed(2)} ${l.d.toFixed(2)} is not ${b.lane[v*2+1].toFixed(2)} ${b.lane[v*2].toFixed(2)}`);
  }
  assert.ok(paved>1000);
  assert.equal(b.geometry().getAttribute('uv').count,b.lane.length/2);
  assert.ok(BLOCK.along<BLOCK.across&&BLOCK.across<.3,'small stones, laid across the track');
  const shader={vertexShader:'#include <common>\n#include <begin_vertex>',fragmentShader:'#include <common>\n#include <color_fragment>'};
  paveTrackway({}).onBeforeCompile(shader);
  assert.match(shader.fragmentShader,/laneHash\( cell \)/);
  assert.doesNotMatch(shader.fragmentShader,/texture2D|sampler/);
});

test('brakes for a person on the rails, stops dead for one who steps out close by, and passes one beside them',()=>{
  const nb=al.legs.nb.path,person=(s,off=0)=>{const q=pathAt(nb,s);return personBox('person',{x:q.x-q.tz*off,z:q.z+q.tx*off});};
  const at=person(150);
  let state=run(initialState(al),Math.round(40/DT),()=>({vehicles:[at]}));
  const gap=clearAhead(nb,state.cars[0].s,at,40,{margin:0});
  assert.equal(state.cars[0].v,0);
  assert.ok(gap>=SERVICE.standoff-.3&&gap<SERVICE.standoff+.6,`stood ${gap.toFixed(2)} m short`);
  state=run(state,Math.round(40/DT));
  assert.ok(state.cars[0].trip>=1,'goes on once the person has left');
  // Steps out 6 m ahead of a car at line speed: nobody is ever run into.
  let out=null,near=Infinity;
  run(initialState(al),Math.round(40/DT),s=>{if(!out&&s.cars[0].v>SERVICE.lineSpeed-.1)out=person(s.cars[0].s+HALF+6);return {vehicles:out?[out]:[]};},
    s=>{if(out)near=Math.min(near,clearAhead(nb,s.cars[0].s,out,40,{margin:0}));});
  assert.ok(out&&near>=0&&near<6);
  assert.ok(!boxesOverlap({...carPose(al,run(initialState(al),1).cars[0]),hl:HALF,hw:HW},out));
  let top=0;
  run(initialState(al),Math.round(30/DT),()=>({vehicles:[person(150,HW+.8)]}),s=>{top=Math.max(top,s.cars[0].v);});
  assert.ok(top>SERVICE.lineSpeed-.01,'full speed past a person who stands clear');
});

test('a rider who sets off shuts the doors first, and the bell rings at each departure and arrival',()=>{
  let state=initialState(al),rung=[],moving=0,shut=null,last={};
  const id=state.cars[0].id;
  assert.equal(state.cars[0].door,1);
  run(state,Math.round(75/DT),()=>({driven:{id,setting:SERVICE.lineSpeed}}),(s,prev,t)=>{
    const c=s.cars[0];
    if(c.v>0&&c.door>0)moving++;
    if(shut===null&&c.door===0)shut=t*DT;
    rung.push(...bellsOf(al,prev,s,last).filter(b=>b.id===id));
  });
  assert.equal(moving,0,'never moves with a door open');
  assert.ok(shut>SERVICE.doorTime*.9&&shut<SERVICE.doorTime*1.2,'the doors take their time: '+shut);
  assert.deepEqual(rung.slice(0,2).map(b=>b.why),['depart','arrive']);
});
