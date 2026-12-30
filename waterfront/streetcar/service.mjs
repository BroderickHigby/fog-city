// The streetcar service, one fixed tick at a time. Pure: stepStreetcars(alignment, state, input)
// returns a new plain-JSON state and never mutates its input. No clock, no randomness: the
// same ticks and inputs give the same service on every run.
//
// Each double-ended car shuttles between the two stub terminals. At a terminal it opens its
// platform-side doors, dwells, closes them and leaves the other way (an end change, as a
// double-ended car does at a crossover terminal). It never jumps: position changes only by
// speed times DT, and a reversal happens while standing at the platform.
//
// Every tick a running car takes the lowest of these speeds:
//  - line speed, and the crossover speed while any part of it is on a crossover
//  - a braking curve to its terminal stop
//  - a braking curve to the crossover entry while another car holds that terminal (interlocking)
//  - a braking curve that stops it `standoff` short of any vehicle actually ahead on the rails it
//    is about to use, now or where that vehicle will be within 2.4 s
// It also never moves its front more than 2 cm into a vehicle that is there now.
import {DT} from '../../src/sim/contract.ts';
import {CAR} from '../../src/sim/car.ts';
import {LAYOUT,SERVICE,SPEC} from './layout.mjs';
import {pathAt} from './alignment.mjs';
import {bodyPose,clearAhead,sweepProbes,railResponse,impactBody,footprintCircles,FOOTPRINT} from './physics.mjs';

const HALF=SPEC.car.length/2;
const clamp=(v,lo,hi)=>Math.min(hi,Math.max(lo,v));
const ticks=seconds=>Math.round(seconds/DT);
export const CAB_KEY='cab';

export function initialState(alignment){
  const car=(id,leg)=>({id,leg,s:alignment.legs[leg].s0,v:0,mode:'dwell',phase:'board',door:1,timer:ticks(SERVICE.firstDeparture),
    trip:0,hold:null,brake:0,impacts:0,lastImpact:null});
  return {version:1,tick:0,cars:[car('pcc-1','nb'),car('pcc-2','sb')]};
}

/** World pose of a car (body on its trucks), with its leg. */
export function carPose(alignment,car){
  const leg=alignment.legs[car.leg];
  return {...bodyPose(leg.path,car.s,alignment.railTop),leg};
}

/**
 * What the cab meets this tick: every car within reach as an ImpactBody (ten circles that
 * carry the body), plus the fixed poles and bumpers. `bodies` must go back into the next
 * stepStreetcars call so contacts are answered with the same body the cab saw.
 */
export function nearbyBodies(alignment,state,cab,reach=12){
  const circles=[],bodies={};
  for(const c of state.cars){
    const p=carPose(alignment,c);
    if(Math.hypot(cab.x-p.x,cab.z-p.z)>FOOTPRINT.halfLength+reach)continue;
    const b=impactBody(c.id,p,c.v);bodies[c.id]=b;
    circles.push(...footprintCircles(p,b));
  }
  for(const f of alignment.fixtures)if(Math.abs(cab.x-f.x)<reach&&Math.abs(cab.z-f.z)<reach)circles.push(f);
  return {circles,bodies};
}

/** A box and world velocity for anything a streetcar must not run into. */
export function vehicleBox(key,state,dimensions={halfLength:CAR.halfLength,halfWidth:CAR.halfWidth}){
  const s=Math.sin(state.heading),c=Math.cos(state.heading),lateral=state.lateral??0;
  return {key,x:state.x,z:state.z,heading:state.heading,hl:dimensions.halfLength,hw:dimensions.halfWidth,
    vx:s*state.speed+c*lateral,vz:-c*state.speed+s*lateral};
}

/** Someone on foot at {x, z}, as a box a streetcar brakes for. */
export function personBox(key,p,vx=0,vz=0){return {key,x:p.x,z:p.z,heading:0,hl:.35,hw:.35,vx,vz};}

function rearA(alignment,car){return pathAt(alignment.legs[car.leg].path,car.s-HALF).a;}
/** True while another car holds the terminal this leg runs into. */
export function blockOccupied(alignment,cars,self){
  const leg=self.leg,block=leg==='nb'?alignment.blocks.north:alignment.blocks.south;
  for(const c of cars){
    if(c.id===self.id)continue;
    if(c.leg===block.entry.leg&&c.s+HALF>=block.entry.s)return true;
    if(c.leg===block.clear.leg){
      const r=rearA(alignment,c);
      if(leg==='nb'?r>block.clear.a:r<block.clear.a)return true;
    }
  }
  return false;
}

/** Distance a car may move before it is `standoff` from something ahead, and what that is. */
function obstruction(alignment,car,others){
  const path=alignment.legs[car.leg].path,v=Math.max(0,car.v);
  const reach=Math.min(path.length-car.s-HALF,v*v/(2*SERVICE.brake)+14);
  let gap=Infinity,now=Infinity,key=null,nowKey=null;
  if(reach<=0)return {gap,now,key,nowKey};
  // The swept corridor: its frame span (a) and lateral span (d), plus the body's half width.
  const f0=pathAt(path,car.s+HALF-2.5),f1=pathAt(path,car.s+HALF+reach);
  const aLo=Math.min(f0.a,f1.a),aHi=Math.max(f0.a,f1.a);
  let dLo=Infinity,dHi=-Infinity;
  for(const q of [f0,f1,pathAt(path,car.s+HALF+reach/2)]){dLo=Math.min(dLo,q.d);dHi=Math.max(dHi,q.d);}
  if(car.leg==='nb'||car.leg==='sb'){dLo=Math.min(dLo,LAYOUT.sb);dHi=Math.max(dHi,LAYOUT.nb);}
  let probes=null;
  for(const o of others){
    const extent=o.hl+o.hw+SPEC.car.width/2+.4;
    const speed=Math.hypot(o.vx,o.vz);
    // Quick reject in the frame: outside the corridor along or across, now or 0.8 to 2.4 s on.
    const local=alignment.frameLocal(o.x,o.z,(aLo+aHi)/2),t=alignment.frameWorld(local.a,0);
    const va=o.vx*t.tx+o.vz*t.tz,vd=-o.vx*t.tz+o.vz*t.tx;
    for(const tau of SERVICE.lookahead){
      if(tau>0&&speed<.05)break;
      const a=local.a+va*tau,d=local.d+vd*tau;
      if(a<aLo-extent||a>aHi+extent||d<dLo-extent||d>dHi+extent)continue;
      probes??=sweepProbes(path,car.s,reach);
      const box={x:o.x+o.vx*tau,z:o.z+o.vz*tau,heading:o.heading,hl:o.hl,hw:o.hw};
      const g=clearAhead(path,car.s,box,reach,{probes});
      if(!Number.isFinite(g))continue;
      // A predicted position counts only if the car would be near it by then.
      if(tau>0&&g>v*tau+SERVICE.standoff+6)continue;
      if(g<gap){gap=g;key=o.key;}
      if(tau===0&&g<now){now=g;nowKey=o.key;}
    }
  }
  return {gap,now,key,nowKey};
}

function streetcarBoxes(alignment,cars,self){
  return cars.filter(c=>c.id!==self.id).map(c=>{
    const p=carPose(alignment,c);
    return {key:c.id,x:p.x,z:p.z,heading:p.heading,hl:HALF,hw:SPEC.car.width/2,vx:p.tx*c.v,vz:p.tz*c.v};
  });
}

/**
 * One tick. input: {contacts, bodies, vehicles}
 *   contacts  the cab's CarContact list from this tick's advanceCab (others are ignored)
 *   bodies    {key: ImpactBody} exactly as handed to the cab this tick (index.js nearby)
 *   vehicles  boxes from vehicleBox(): the cab (key CAB_KEY) and active traffic
 */
/** A race's hold on the track: looked for this far past the braking distance, this far ahead of a platform; stopped this far short (m). */
export const RAIL_HOLD=Object.freeze({look:30,dwell:40,short:4});
/** Metres from the car's nose along `path` to the first point `held` there, within `reach`; Infinity if none. */
export function heldAhead(path,s,reach,held){
  for(let d=0;d<=reach;d+=4){const p=pathAt(path,Math.min(path.length,s+HALF+d));if(held(p.x,p.z))return d;}
  return Infinity;
}
export function stepStreetcars(alignment,state,input={}){
  // driven: {id, setting} when the player has the controls of one car (waterfront/any-car):
  // its speed follows the setting (m/s) up to line speed; the terminal, interlocking and
  // standoff limits still hold, so the other car keeps its spacing.
  // held(x,z): true where a race holds the track (race/rail-hold.mjs); a car stops short of it, at
  // the platform when it is there, and goes on once it is clear. Without it nothing changes.
  const {contacts=[],bodies={},vehicles=[],driven=null,held=null}=input;
  const tick=state.tick+1,cars=[];
  for(const old of state.cars){
    const car={...old};
    // 1. Contact: the equal and opposite impulse, along the rails only.
    const hit=contacts.find(k=>k.key===car.id),body=bodies[car.id];
    if(hit&&body){
      const r=railResponse(body,hit);
      car.v+=r.along;car.impacts++;
      car.lastImpact={tick,along:r.along,across:r.across,impulse:r.impulse,speed:hit.speed};
    }
    const leg=alignment.legs[car.leg],path=leg.path;
    const others=[...vehicles,...streetcarBoxes(alignment,state.cars,car)];
    const curve=(d,vEnd=0)=>Math.sqrt(Math.max(0,vEnd*vEnd+2*SERVICE.brake*Math.max(0,d)));
    let allow=SERVICE.lineSpeed,hold=null;
    const player=driven&&driven.id===car.id?clamp(driven.setting,0,SERVICE.lineSpeed):null;
    // The player's car ends its stop when it is given a speed. Its doors shut first, as on any trip.
    if(player!==null&&car.mode==='dwell'&&player>.05&&(car.phase==='open'||car.phase==='board'))car.phase='close';
    if(car.mode==='dwell'){
      allow=0;
      if(car.phase==='open'){car.door=Math.min(1,car.door+DT/SERVICE.doorTime);if(car.door>=1){car.phase='board';car.timer=ticks(SERVICE.dwell);}}
      else if(car.phase==='board'){car.timer--;if(car.timer<=0)car.phase='close';}
      else if(car.phase==='close'){car.door=Math.max(0,car.door-DT/SERVICE.doorTime);if(car.door<=0)car.phase='ready';}
      if(car.phase==='ready'){
        const ahead=obstruction(alignment,{...car,v:SERVICE.lineSpeed*.5},others);
        if(held&&heldAhead(path,car.s,RAIL_HOLD.dwell,held)<Infinity)hold='race';
        else if(ahead.gap>SERVICE.standoff+1){car.mode='run';car.phase=null;}
        else hold='vehicle';
      }
    }
    let nowGap=Infinity,nowKey=null;
    if(car.mode==='run'){
      if(player!==null){allow=Math.min(allow,player);if(player<.05)hold='driver';}
      const front=car.s+HALF,rear=car.s-HALF,[c0,c1]=leg.crossover;
      allow=Math.min(allow,curve(leg.s1-car.s));
      if(rear<c1){
        const limit=front>=c0?SERVICE.crossoverSpeed:curve(c0-front,SERVICE.crossoverSpeed);
        if(limit<allow){allow=limit;}
      }
      const entry=(car.leg==='nb'?alignment.blocks.north:alignment.blocks.south).entry.s;
      if(front<entry+.5&&blockOccupied(alignment,state.cars,car)){
        const limit=curve(entry-front);
        if(limit<allow){allow=limit;hold='interlocking';}
      }
      if(held){
        const d=heldAhead(path,car.s,car.v*car.v/(2*SERVICE.brake)+RAIL_HOLD.look,held);
        if(d<Infinity){const limit=curve(d-RAIL_HOLD.short);if(limit<allow){allow=limit;hold='race';}}
      }
      const ahead=obstruction(alignment,car,others);
      nowGap=ahead.now;nowKey=ahead.nowKey;
      if(Number.isFinite(ahead.gap)){
        const limit=curve(ahead.gap-SERVICE.standoff);
        if(limit<allow){allow=limit;hold='vehicle';}
      }
    }
    // 2. Drive or brake toward the allowed speed (dead-beat on the braking curve).
    // (the player's own braking is the service brake; the limits ahead keep the emergency rate)
    const floor=player!==null&&(hold===null||hold==='driver')?-SERVICE.brake:-SERVICE.emergency;
    let accel=clamp((allow-car.v)/DT,floor,SERVICE.accel);
    if(car.v<0)accel=Math.min(SERVICE.emergency,-car.v/DT);
    const v0=car.v;
    car.v=car.v+accel*DT;
    if(v0>=0&&car.v<0)car.v=0;
    car.brake=clamp(-accel/SERVICE.emergency,0,1);
    let s=car.s+car.v*DT;
    // 3. Never drive into a vehicle that is there now. The cab exchanges momentum with the
    // car on its next step, so against the cab the car keeps its speed into the contact.
    if(s>car.s+nowGap+.02){
      s=car.s+Math.max(0,nowGap)+.02;
      if(nowKey!==CAB_KEY)car.v=0;
      hold='contact';
    }
    s=clamp(s,HALF+.3,path.length-HALF-.3);
    car.s=s;
    car.hold=hold;
    // 4. Arrival: stop at the platform and change ends.
    if(car.mode==='run'&&car.s>=leg.s1-.02&&car.v<.05){
      const next=alignment.legs[leg.next];
      car.s=next.s0-(car.s-leg.s1);car.v=0;car.leg=next.id;car.mode='dwell';car.phase='open';car.door=0;car.trip++;
    }
    cars.push(car);
  }
  return {version:1,tick,cars};
}

/** Plain summary for telemetry and tests. */
export function serviceInfo(alignment,state){
  return state.cars.map(c=>{
    const p=carPose(alignment,c);
    return {id:c.id,leg:c.leg,destination:p.leg.destination,mode:c.mode,phase:c.phase,door:+c.door.toFixed(2),speed:+c.v.toFixed(2),
      s:+c.s.toFixed(2),a:+pathAt(p.leg.path,c.s).a.toFixed(1),x:+p.x.toFixed(2),z:+p.z.toFixed(2),hold:c.hold,trip:c.trip,impacts:c.impacts};
  });
}
