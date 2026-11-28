// When a person on foot reacts to the cab. Deterministic and plain data: what a person remembers
// of the cab lives on the person (`w.cabSeen`), and their own timing comes from their id.
//
// The dodge's full footprint (src/sim/dodge.ts vehicleOfCar) assumes the driver may turn as hard
// as the tyres allow and widens 1 m/s on top: right for where to land, but on a sidewalk it sends
// people running from a cab passing straight down its lane, or braking toward the curb. People
// react to what the cab is doing instead: its velocity, its turn now, and the braking they have
// seen over the last ticks, with a narrow allowance for what they cannot see yet. They move when
// that conflict lasts, and each person at their own moment: when the run clear of it plus their
// own reaction time fills the time left, or the dive to where they will really land does. When
// only the run clear itself fits, they go at once. The last-resort clearance (crowd.mjs override)
// is not changed by any of this.
import {predictPaths,boxDistance,sweepClearance,runTime,horizonS,DODGE_PROFILE,DODGE_MIN_SPEED,REACT_S,WATCH_M,SAMPLE_S,SLIP_RAD} from '../../src/sim/dodge.ts';
import {DT} from '../../src/sim/contract.ts';

const PERSON=DODGE_PROFILE.person;
/** How fast the conflict allowance widens with time, m/s (the dodge's own footprint: 1 m/s). */
export const SPREAD_MPS=.2;
/** A person runs to this much past the margin (crowd.mjs dodgeSpot lands margin + 0.15 clear). */
export const ESCAPE_EXTRA_M=.15;
/** Serious danger: the run clear plus this much is all the time left, seconds. Acted on at once (and a dive to the landing that leaves no more, once it lasts). */
export const SERIOUS_PAD_S=.2;
/** A person's own reaction time, seconds, from their id, between these. */
export const LAG_S=Object.freeze([.3,.7]);
/** A conflict lasts this many ticks, from the person's id, before an ordinary reaction. */
export const SUSTAIN_TICKS=Object.freeze([3,6]);
/**
 * The longest a person looks ahead, seconds, from their id: the dodge's REACT_S less up to this
 * much ("no reason for them to run away unless I'm about to hit them", dodge.ts). Serious danger
 * (SERIOUS_PAD_S) still sends everyone at once, so nobody waits past their own run clear.
 */
export const WINDOW_SPAN_S=.25;
/** The dive lengths crowd.mjs dodgeSpot tries, metres, nearest first. */
export const LANDING_STEPS_M=Object.freeze([1.3,1.9,2.7,3.6,4.8,5.5]);
/** Braking a person counts on: this share of what they saw, once above BRAKE_MIN, up to BRAKE_MAX m/s^2. */
export const BRAKE_SHARE=.95,BRAKE_MIN=.8,BRAKE_MAX=8;
/** Crosswalk evasion: the footprint walkers keep from the cab (crosswalks.mjs willReachWalker). */
export const WALK_BUFFER_M=1.1,WALK_SIDE_M=.63,WALK_SAMPLE_S=1/40,WALK_SERIOUS_S=.8;
const SLIP_COS=Math.cos(SLIP_RAD);

function hash(n){let h=n>>>0;h=Math.imul(h^(h>>>16),0x85ebca6b);h=Math.imul(h^(h>>>13),0xc2b2ae35);return (h^(h>>>16))>>>0;}
const unit=n=>hash(n)/4294967296;

/** A person's own timing: reaction time and look-ahead window (seconds), and how many ticks a conflict must last. */
export function personalTiming(id){
  const n=(id|0)^0x2f6b1d93;
  return {
    lag:LAG_S[0]+(LAG_S[1]-LAG_S[0])*unit(n),
    sustain:SUSTAIN_TICKS[0]+Math.floor(unit(n^0x51ed27)*(SUSTAIN_TICKS[1]-SUSTAIN_TICKS[0]+1)),
    window:REACT_S-WINDOW_SPAN_S*unit(n^0x7f4a7c15),
  };
}

/**
 * What a person remembers of the cab, updated once a tick: where it was, its speed, the braking
 * seen (smoothed) and for how many ticks a conflict has lasted. A look that is not one tick after
 * the last (the person was away or dodging, the cab was placed) starts over.
 */
export function watchCab(w,x,z,speed){
  const m=w.cabSeen;
  let fresh=false,decel=0;
  if(m){
    const moved=Math.hypot(x-m.x,z-m.z),expect=(m.speed+speed)/2*DT;
    fresh=Math.abs(moved-expect)<=.3*expect+.02;
    if(fresh){const a=(m.speed-speed)/DT;decel=m.fresh?m.decel*.6+a*.4:a;}
  }
  const next={x,z,speed,decel,fresh,n:fresh?m.n:0};
  w.cabSeen=next;
  return next;
}
/** The braking a person counts on from what they have seen, m/s^2. */
export function brakingSeen(m){
  return m.fresh&&m.decel>BRAKE_MIN?Math.min(BRAKE_MAX,m.decel)*BRAKE_SHARE:0;
}

/**
 * The path a cab holding its grip takes: along its velocity, turning at its yaw rate, its body
 * following, braking at `decel` to a stop; samples every SAMPLE_S over the dodge's own horizon
 * (horizonS).
 */
export function grippingPath(v,decel){
  const n=Math.ceil(horizonS(v.speed)/SAMPLE_S-1e-9);
  let x=v.x,z=v.z,ux=v.vx/v.speed,uz=v.vz/v.speed,fx=v.fx,fz=v.fz,speed=v.speed;
  const out=[{t:0,x,z,fx,fz}];
  for(let k=1;k<=n;k++){
    const t=k*SAMPLE_S,a=v.yawRate*SAMPLE_S;
    const next=Math.max(0,speed-decel*SAMPLE_S);
    const d=next===0&&decel>0?speed*speed/(2*decel):(speed+next)/2*SAMPLE_S;
    const ch=Math.cos(a/2),sh=Math.sin(a/2),c=Math.cos(a),s=Math.sin(a);
    x+=(ux*ch-uz*sh)*d;z+=(uz*ch+ux*sh)*d;
    [ux,uz]=[ux*c-uz*s,uz*c+ux*s];[fx,fz]=[fx*c-fz*s,fz*c+fx*s];
    speed=next;
    out.push({t,x,z,fx,fz});
    if(speed===0)break;
  }
  return out;
}

/**
 * The cab's footprint as people see it: the path it takes holding its grip (grippingPath); while
 * it slides (its velocity more than SLIP_RAD off its nose), also the dodge's straight slide and the
 * line along its nose (predictPaths). No hardest-turn arc. Worked out once per vehicle and braking
 * (the vehicle is new every tick).
 */
export function seenPaths(v,decel){
  const key=Math.round(decel*4)/4;
  const cache=v.seenPaths??(v.seenPaths=new Map());
  let e=cache.get(key);
  if(!e){
    const sliding=(v.vx*v.fx+v.vz*v.fz)/v.speed<SLIP_COS;
    const paths=[grippingPath(v,key)];
    if(sliding)paths.push(...predictPaths({x:v.x,z:v.z,fx:v.fx,fz:v.fz,vx:v.vx,vz:v.vz,speed:v.speed,yawRate:v.yawRate,decel:key,react:0,route:null,spread:0}));
    let minX=v.x,maxX=v.x,minZ=v.z,maxZ=v.z,tMax=0;
    for(const p of paths)for(const s of p){minX=Math.min(minX,s.x);maxX=Math.max(maxX,s.x);minZ=Math.min(minZ,s.z);maxZ=Math.max(maxZ,s.z);tMax=Math.max(tMax,s.t);}
    const pad=v.hl+v.hw+PERSON.margin+SPREAD_MPS*tMax;
    e={paths,sliding,minX:minX-pad,maxX:maxX+pad,minZ:minZ-pad,maxZ:maxZ+pad};
    cache.set(key,e);
  }
  return e;
}

/** The first moment the seen footprint comes within the margin of (px, pz), with the run clear of it. */
export function seenConflict(v,px,pz,decel,margin=PERSON.margin){
  const e=seenPaths(v,decel);
  if(px<e.minX||px>e.maxX||pz<e.minZ||pz>e.maxZ)return null;
  let best=null;
  for(const path of e.paths){
    for(const s of path){
      if(best&&s.t>=best.t)break;
      if(boxDistance(px,pz,s.x,s.z,s.fx,s.fz,v.hl,v.hw)<margin+SPREAD_MPS*s.t){best={t:s.t,sample:s};break;}
    }
  }
  if(!best)return null;
  const s=best.sample,side=Math.abs(-(px-s.x)*s.fz+(pz-s.z)*s.fx);
  const escape=Math.max(.25,v.hw+margin+ESCAPE_EXTRA_M+SPREAD_MPS*best.t-side);
  best.run=runTime(escape,PERSON.speed,PERSON.accel);
  return best;
}

/**
 * How long the dive a person will make takes, seconds: to the nearest spot on their side that
 * crowd.mjs dodgeSpot accepts (clear of the dodge's full footprint by the margin and 0.15 m).
 * Only asked once the cab really is coming at them; it says when they must go, not whether.
 */
export function landingRun(v,px,pz){
  const rx=-v.fz,rz=v.fx,side=Math.sign((px-v.x)*rx+(pz-v.z)*rz)||1;
  for(const d of LANDING_STEPS_M){
    if(sweepClearance(v,px+rx*side*d,pz+rz*side*d)>=PERSON.margin+ESCAPE_EXTRA_M)return runTime(d,PERSON.speed,PERSON.accel);
  }
  return runTime(LANDING_STEPS_M.at(-1),PERSON.speed,PERSON.accel);
}

/**
 * Whether person `w` gets out of the cab's way now (crowd.mjs threatened): the cab's hit, or
 * null. Called once a tick for everyone near the cab who is not mid-dive. Only a conflict with
 * what the cab is doing counts (seenConflict), and only within REACT_S. It has to last the
 * person's SUSTAIN ticks, and then they go at their own moment: within their window once their
 * run clear plus their reaction time fills the time left, or once the dive to where they will
 * land (landingRun) does. A conflict that leaves only the run clear itself (SERIOUS_PAD_S) is
 * acted on at once.
 */
export function cabThreat(v,w){
  const m=watchCab(w,v.x,v.z,v.speed);
  if(!v.moving||v.speed<DODGE_MIN_SPEED||Math.abs(w.x-v.x)>WATCH_M||Math.abs(w.z-v.z)>WATCH_M){m.n=0;return null;}
  const hit=seenConflict(v,w.x,w.z,brakingSeen(m));
  m.n=hit&&hit.t<=REACT_S?m.n+1:0;
  if(!hit||hit.t>REACT_S)return null;
  if(hit.t<=hit.run+SERIOUS_PAD_S)return hit;
  const {lag,sustain,window}=personalTiming(w.id);
  if(m.n<sustain)return null;
  return hit.t<=Math.min(window,hit.run+lag)||hit.t<=landingRun(v,w.x,w.z)+SERIOUS_PAD_S?hit:null;
}

/**
 * The first moment, within `horizon` seconds, that a walker heading for `target` at `pace` comes
 * within the cab's footprint (crosswalks.mjs willReachWalker: its length plus WALK_BUFFER_M ahead
 * and behind, its width plus WALK_SIDE_M each side), the cab braking at `decel`; or null.
 */
export function walkConflict(w,target,car,pace,decel,horizon,length=4.72,width=1.93){
  const fx=Math.sin(car.heading),fz=-Math.cos(car.heading),dir=car.speed<0?-1:1,speed=Math.abs(car.speed);
  const dx=target.x-w.x,dz=target.z-w.z,dist=Math.hypot(dx,dz),ux=dist>0?dx/dist:0,uz=dist>0?dz/dist:0;
  const stop=decel>0?speed/decel:Infinity,halfL=length/2+WALK_BUFFER_M,halfW=width/2+WALK_SIDE_M;
  for(let t=0;t<=horizon+1e-9;t+=WALK_SAMPLE_S){
    const tc=Math.min(t,stop),travel=dir*(speed*tc-.5*decel*tc*tc);
    const walked=Math.min(dist,pace*t);
    const rx=w.x+ux*walked-(car.x+fx*travel),rz=w.z+uz*walked-(car.z+fz*travel);
    if(Math.abs(rx*fx+rz*fz)<=halfL&&Math.abs(-rx*fz+rz*fx)<=halfW)return t;
  }
  return null;
}

/**
 * Whether a walker on a crosswalk evades the cab now (crosswalks.mjs, the crossing phase): a
 * conflict within `horizon` that lasts the walker's own SUSTAIN ticks, counting the braking they
 * have seen, or one within WALK_SERIOUS_S at once. A cab yielding short of them is no conflict; a
 * cab stopped across their way is.
 */
export function crosswalkThreat(w,target,car,pace,horizon){
  // (A cab stopped across their way is a conflict too: its footprint just does not move.)
  const m=watchCab(w,car.x,car.z,Math.abs(car.speed));
  const t=walkConflict(w,target,car,pace,brakingSeen(m),horizon);
  m.n=t===null?0:m.n+1;
  if(t===null)return false;
  const serious=t<=WALK_SERIOUS_S;
  return serious||m.n>=personalTiming(w.id).sustain;
}
