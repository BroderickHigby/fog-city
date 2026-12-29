import {DT} from '../../src/sim/contract.ts';
import {signalAspect} from '../../src/sim/traffic-signals.ts';
import {propsNear} from '../../src/sim/props.ts';
import {decodeJunction} from '../../src/render/street-markings.ts';
import {solidAt,JUNCTION_TOP} from './places.mjs';
import {crosswalkThreat} from './reaction.mjs';
import {slidePast} from './walk-around.mjs';
import {standHeld} from '../small-talk/hold.mjs';

const FIRST_ID=700000;
const SPEEDS=[1.23,1.44,1.33];
const STOP_BUFFER=1.1;

// Follow the middle of a marked band between two real sidewalks. The t axis
// points upstream along the incoming edge, d across its carriageway.
function point(j,l,t,d){
  return {x:j.x+l.ox+l.ux*t-l.uz*d,z:j.z+l.oz+l.uz*t+l.ux*d};
}

function clearWalk(world,curbs,roadside,from,to,sidewalk){
  const length=Math.hypot(to.x-from.x,to.z-from.z);
  for(let i=0,n=Math.ceil(length/.75);i<=n;i++){
    const k=i/n,x=from.x+(to.x-from.x)*k,z=from.z+(to.z-from.z)*k;
    if(solidAt(world,x,z,.34))return false;
    if(sidewalk&&k*length>3&&curbs.contact(x,z)<.11)return false;
    if(propsNear(world,x,z,1.5).some(p=>Math.hypot(x-p.x,z-p.z)<p.r+.32))return false;
    if(roadside?.nearby({x,z}).some(p=>!p.body&&Math.hypot(x-p.x,z-p.z)<p.r+.32))return false;
  }
  return true;
}

function walkingPath(j,l,i,world,curbs,roadside){
  // Each traveler has a place in the band. Returning travelers use the same
  // stripe. The longitudinal offset lets people pass shoulder to shoulder.
  const mid=(l.from+l.to)/2+(i-1)*.86;
  if(mid<l.from+.25||mid>l.to-.25)return null;
  const endpoints=[-1,1].map((side,n)=>{
    for(const extra of [1.10+.12*i,.65,1.85]){
      const offset=side*(l.half+extra),lip=point(j,l,mid,offset);
      for(const metres of [19+4*i+5*n,13.5]){
        const away=point(j,l,mid+metres,offset);
        if(clearWalk(world,curbs,roadside,lip,away,true))return {lip,away};
      }
    }
    return null;
  });
  if(endpoints.some(e=>!e))return null;
  if(!clearWalk(world,curbs,roadside,endpoints[0].lip,endpoints[1].lip,false))return null;
  return endpoints;
}

function move(w,target,speed,player){
  const dx=target.x-w.x,dz=target.z-w.z,d=Math.hypot(dx,dz);
  if(d<1e-5){w.v=0;return true;}
  const bearing=Math.atan2(dx,-dz);
  const turn=Math.atan2(Math.sin(bearing-w.heading),Math.cos(bearing-w.heading));
  const turnStep=(w.evasion?9:5)*DT;
  w.heading+=Math.max(-turnStep,Math.min(turnStep,turn));
  // A retreat reverses direction along the same narrow stripe. Plant and
  // turn first so a forward stride never plays backwards across the street.
  if(Math.abs(turn)>Math.PI/6){w.v=0;return false;}
  w.v=Math.min(speed,w.v+2.05*DT,d/DT);
  const x0=w.x,z0=w.z;
  w.x+=dx*w.v*DT/d;w.z+=dz*w.v*DT/d;
  if(slidePast(w,player,x0,z0,target,DT))return false;
  return d<=w.v*DT+1e-5;
}

export function willReachWalker(w,target,vehicle,pace,horizon=18){
  const car=vehicle.state??vehicle;
  if(Math.abs(car.x-w.x)>125||Math.abs(car.z-w.z)>125)return false;
  const h=car.heading,sx=Math.sin(h),cz=Math.cos(h),v=car.speed;
  const length=vehicle.model?.lengthM??4.72,width=vehicle.model?.totalWidthM??1.93;
  const dx=target.x-w.x,dz=target.z-w.z,dist=Math.hypot(dx,dz);
  const duration=Math.min(horizon,dist/pace+1.2);
  // Test the relative trajectory as a line against the expanded footprint.
  // Continuous time avoids missing a fast car between sample points.
  const travel=dist/pace;
  const relative=(pedSpeed,from,to,px,pz)=>{
    const rx=px-car.x-sx*v*from,rz=pz-car.z+cz*v*from;
    const vx=(dist>0?dx/dist*pedSpeed:0)-sx*v,vz=(dist>0?dz/dist*pedSpeed:0)+cz*v;
    let start=0,end=to-from;
    for(const [at,vel,half] of [[rx*sx-rz*cz,vx*sx-vz*cz,length/2+STOP_BUFFER],[rx*cz+rz*sx,vx*cz+vz*sx,width/2+.63]]){
      if(Math.abs(vel)<1e-6){if(Math.abs(at)>half)return false;}
      else {const a=(-half-at)/vel,b=(half-at)/vel;start=Math.max(start,Math.min(a,b));end=Math.min(end,Math.max(a,b));}
    }
    return start<=end;
  };
  return relative(pace,0,Math.min(duration,travel),w.x,w.z)||
    (duration>travel&&relative(0,travel,duration,target.x,target.z));
}

function hasWalkTime(controls,site,tick,seconds){
  const end=tick+Math.ceil(seconds/DT);
  for(let t=tick;t<end;t+=60)if(signalAspect(controls,site.node,site.edge,t)!=='red')return false;
  return signalAspect(controls,site.node,site.edge,end)==='red';
}

function startPerson(id,site,path,index){
  const direction=(id+index)%3===0?1:0,from=path[direction],k=.2+((id*17)%71)/100;
  return {id,site,path,direction,phase:'approach',pace:SPEEDS[index],v:0,
    x:from.away.x+(from.lip.x-from.away.x)*k,z:from.away.z+(from.lip.z-from.away.z)*k,
    heading:Math.atan2(from.lip.x-from.away.x,from.away.z-from.lip.z),base:JUNCTION_TOP,
    timer:0,completed:0,waitTicks:0,evasion:null,role:'crosswalk',visible:true,knockable:true,fall:null};
}

export function createCrosswalks({world,route,curbs,markings,intersections,roadside}){
  const raw=new Map(markings.junctions.map(j=>[j.id,j]));
  const sites=[],people=[],crossing=[];
  for(const rule of intersections.forRoute(route)){
    // The northbound Embarcadero has a separate carriageway and a railway
    // reservation. Only use two-way blocks with a clear landing on both sides.
    const street=route.street(rule.s);
    if(rule.kind!=='signal'||street.oneway||sites.some(s=>Math.abs(s.s-rule.s)<105))continue;
    const j=decodeJunction(raw.get(rule.node)),l=j?.legs.find(leg=>leg.edge===rule.edge);
    if(!l?.style||!intersections.controls.get(rule.node)?.approaches.has(rule.edge))continue;
    const site={node:rule.node,edge:rule.edge,s:rule.s};
    for(const i of [0,1,2]){
      const path=walkingPath(j,l,i,world,curbs,roadside);
      if(path)people.push(startPerson(FIRST_ID+people.length,site,path,i));
    }
    if(people.at(-1)?.site===site)sites.push(site);
  }

  /** One tick. `closed`: a race has the street, so nobody steps off the curb (a person already on it walks on).
   *  `player` on foot: nobody walks through them. `talk`: who stands and talks with them (small-talk/hold.mjs), never out in the street. */
  function step(car,vehicles,tick,closed=false,player=null,talk=null){
    crossing.length=0;
    for(const w of people){
      const from=w.path[w.direction],to=w.path[1-w.direction];
      // (near the car, or near the player who has left it)
      const far=at=>Math.abs(at.x-from.lip.x)>250||Math.abs(at.z-from.lip.z)>250;
      if(far(car)&&(!player||far(player)))continue;
      if(w.fall){if(w.phase==='crossing')crossing.push(w);continue;} // (tumble.mjs)
      if(w.phase!=='crossing'&&standHeld(talk,w,DT))continue;
      switch(w.phase){
        case 'approach':
          if(move(w,from.lip,w.pace,player)){w.phase='wait';w.v=0;w.timer=.8+(w.id%9)*.12;}
          break;
        case 'wait':{
          w.waitTicks++;w.timer-=DT;
          w.heading=Math.atan2(to.lip.x-w.x,w.z-to.lip.z)+.24*Math.sin(tick*DT*1.5+w.id);
          if(closed||w.timer>0||(tick+w.id)%9!==0)break;
          const distance=Math.hypot(to.lip.x-w.x,to.lip.z-w.z);
          if(!hasWalkTime(intersections.controls,w.site,tick,distance/w.pace+2))break;
          if(willReachWalker(w,to.lip,car,w.pace)||vehicles.some(v=>v.active&&willReachWalker(w,to.lip,v,w.pace)))break;
          w.phase='crossing';
          break;
        }
        case 'crossing':{
          // A driver can turn or accelerate after someone has stepped out.
          // The person can retreat to the near curb or hurry to the far one.
          // Only a lasting conflict with what the cab is doing (its braking counted) sends them.
          if(!w.evasion&&crosswalkThreat(w,to.lip,car,w.pace,1.6)){
            const near=Math.hypot(from.lip.x-w.x,from.lip.z-w.z);
            const far=Math.hypot(to.lip.x-w.x,to.lip.z-w.z);
            w.evasion=near<far&&!willReachWalker(w,from.lip,car,2.85,1.4)?'retreat':'hurry';
          }
          const returning=w.evasion==='retreat',end=returning?from.lip:to.lip;
          if(move(w,end,w.evasion?2.85:w.pace,player)){
            w.evasion=null;
            if(returning){w.phase='wait';w.timer=1.8;w.v=0;}
            else {w.phase='leave';w.completed++;}
          }
          break;
        }
        case 'leave':
          if(move(w,to.away,w.pace,player)){w.phase='rest';w.timer=29+(w.id*7+w.completed*11)%53;w.v=0;}
          break;
        case 'rest':
          w.timer-=DT;
          if(w.timer<=0){w.direction=1-w.direction;w.phase='approach';}
          break;
      }
      if(w.phase==='crossing')crossing.push(w);
    }
  }

  function reset(){
    crossing.length=0;
    for(const w of people)Object.assign(w,startPerson(w.id,w.site,w.path,SPEEDS.indexOf(w.pace)));
  }

  return {people,sites,crossing,step,reset};
}

// Speed a driver can keep while leaving room for a person on the crossing.
// Project only the next few seconds of the walk, so a person who has passed
// our lane releases the brake before they reach the far sidewalk.
export function pedestrianSpeedLimit(car,people,requested,halfLength=2.36){
  let limit=requested;
  const fx=Math.sin(car.heading),fz=-Math.cos(car.heading);
  for(const w of people){
    const dx=w.x-car.x,dz=w.z-car.z,along=dx*fx+dz*fz;
    if(along< -halfLength||along>Math.max(64,car.speed*3.4+11))continue;
    const lateral=dx*(-fz)+dz*fx;
    // (a body of nearbyObjects is only a place, with no way it walks: it stands. Without this it stopped a car from any side.)
    const heading=w.heading??0,pace=w.heading===undefined?0:Math.max(w.v??0,w.pace??w.pref??1.3);
    const vx=Math.sin(heading)*pace,vz=-Math.cos(heading)*pace;
    const sideSpeed=vx*(-fz)+vz*fx;
    const ahead=lateral+sideSpeed*Math.min(3,Math.max(.7,along/Math.max(2,car.speed)));
    if(Math.min(lateral,ahead)>1.65||Math.max(lateral,ahead)<-1.65)continue;
    const gap=Math.max(0,along-halfLength-2.1);
    limit=Math.min(limit,Math.max(0,Math.sqrt(3.8**2+2*3.8*gap)-3.8));
  }
  return limit;
}
