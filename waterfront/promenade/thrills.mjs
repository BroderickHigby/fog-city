// People who see a car come past fast: they stop and turn to it, and some cheer with a hop, some film it with a phone,
// and those at the curb step back from it first. Pure and deterministic, like the crowd: who does what comes from the
// person's id. It never puts anyone in the car's way (the dodge of crowd.mjs comes first), and nobody leaves the sidewalk.
import {DT} from '../../src/sim/contract.ts';

/** A car is worth a look from this speed (m/s; 14 is 31 mph), when it comes by within SIDE_M of a person. */
export const FAST_MPS=14,SIDE_M=13;
/** They notice it from AHEAD_M in front of them until it is BEHIND_M past. */
export const AHEAD_M=42,BEHIND_M=6;
/** Nobody does it again within this many seconds, and one car does not stop a whole street: this share of people reacts. */
export const REST_S=9,SHARE=.7;
/** A person this near its path steps back first, by BACK_M in BACK_S. */
export const CURB_M=5.5,BACK_M=.75,BACK_S=.4;

function hash(n){let h=n>>>0;h=Math.imul(h^(h>>>16),0x85ebca6b);h=Math.imul(h^(h>>>13),0xc2b2ae35);return (h^(h>>>16))>>>0;}
const unit=(n)=>hash(n)/4294967296;

/** What person `id` does the `n`th time: 'cheer', 'film' or 'look'. */
export function thrillKind(id,n=0){const k=unit(Math.imul(id+1,0x9e3779b1)^n*7919);return k<.42?'cheer':k<.74?'film':'look';}

const free=(w)=>!w.dodge&&!w.fall&&!w.jog&&!w.onFare&&!w.thrill&&!w.crossing&&w.customer===undefined&&(w.mode==='walk'||w.mode==='pause'||w.mode==='stand'||w.mode==='talk');

/** Once a tick: who of the people near the car (`active`) starts to react to it. */
export function noticeFastCar(state,car,active){
  const speed=Math.abs(car.speed);
  if(speed<FAST_MPS)return;
  const sign=car.speed<0?-1:1,fx=Math.sin(car.heading)*sign,fz=-Math.cos(car.heading)*sign;
  for(const w of active){
    const dx=w.x-car.x,dz=w.z-car.z,along=dx*fx+dz*fz,side=Math.abs(dz*fx-dx*fz);
    if(along<-BEHIND_M||along>AHEAD_M||side>SIDE_M||!free(w)||state.hail?.id===w.id)continue;
    if((w.thrilled??-Infinity)>state.tick)continue;
    const n=w.thrills??0;
    // (whoever does not care today is not asked again while this car goes by)
    w.thrilled=state.tick+Math.round((REST_S+4*unit(w.id^n))/DT);w.thrills=n+1;
    if(unit(Math.imul(w.id,31)^n*104729)>SHARE)continue;
    const wait=Math.round((.05+.35*unit(w.id^0x51ed27))/DT),kind=thrillKind(w.id,n);
    w.thrill={kind,start:state.tick+wait,end:state.tick+wait+Math.round((kind==='look'?1.6:2.4+1.6*unit(w.id^0x2f6b1d))/DT),back:side<CURB_M?BACK_M*(.7+.5*unit(w.id^77)):0};
  }
}

/** A loud thing at (x, z), once: the people within `radius` turn to it, and most of them cheer or film. */
export function noticeLoud(state,{x,z,radius},people){
  for(const w of people){
    if(Math.hypot(w.x-x,w.z-z)>radius||!free(w)||state.hail?.id===w.id)continue;
    const n=w.thrills??0,wait=Math.round((.05+.4*unit(w.id^0x51ed27))/DT);
    w.thrills=n+1;w.thrilled=state.tick+Math.round(REST_S/DT);
    if(unit(Math.imul(w.id,31)^n*104729)>SHARE)continue;
    w.thrill={kind:thrillKind(w.id,n),start:state.tick+wait,end:state.tick+wait+Math.round((2.2+1.4*unit(w.id^0x2f6b1d))/DT),back:0,at:{x,z}};
  }
}

/** One tick of a person who reacts. False when they go on with their walk. */
export function stepThrill(state,w,car,track,turnToward,accel){
  const h=w.thrill,t=(state.tick-h.start)*DT;
  if(state.tick>=h.end||w.mode==='cross'||w.mode==='wait'){w.thrill=null;return false;}
  if(t<0)return false;
  w.v=Math.max(0,w.v-accel*2.5*DT);
  if(w.v>.02)w.s+=w.dir*w.v*DT;
  const run=track.runs[w.run];
  if(run)w.s=Math.max(run[0],Math.min(run[1],w.s));
  // (away from the street: the band's far edge is as far as they go)
  if(h.back&&t<BACK_S)w.u=Math.max(w.u,Math.min(track.band(w.s)[1],w.u+h.back*DT/BACK_S));
  const at=h.at??car;
  turnToward(w,Math.atan2(at.x-w.x,w.z-at.z),6);
  return true;
}

/** How high the feet of a person who cheers are at tick `tick` (m): small hops. */
export function cheerHop(w,tick){
  const h=w.thrill;
  if(h?.kind!=='cheer'||tick<h.start+18||tick>h.end-12)return 0;
  return .13*Math.max(0,Math.sin((tick-h.start-18)*DT*Math.PI*2.4+(w.id%5)));
}
/** How far into the gesture a person is, 0 to 1 (arms go up and come down). */
export function thrillWeight(w,tick){
  const h=w.thrill;
  if(!h||h.kind==='look'||tick<h.start)return 0;
  const k=Math.min(1,(tick-h.start)*DT/.35,(h.end-tick)*DT/.35);
  return k<=0?0:k*k*(3-2*k);
}
