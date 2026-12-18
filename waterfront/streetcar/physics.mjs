// Rail-bound contact physics for the streetcar. Pure.
//
// The cab's own step (src/sim/car.ts stepCar) meets a streetcar as an ImpactBody: ten circles
// along the body for detection and the body's box for the contact (v25 box contact). The cab
// takes its share of the impulse there. The streetcar takes the equal and opposite impulse
// (bodyAfter), but only its component along the rails: the rails resist the rest.
import {bodyAfter} from '../../src/sim/car.ts';
import {SPEC} from './layout.mjs';
import {pathAt} from './alignment.mjs';

const C=SPEC.car,HALF=C.length/2,HW=C.width/2,TRUCK=C.truckCentres/2;
export const FOOTPRINT=Object.freeze({halfLength:HALF,halfWidth:HW,circles:10});

/**
 * Body pose of a car whose centre is at arc length s on a path. The body is rigid and rests on
 * its two trucks, so on a curve its centre sits inside the rail centre line (realistic overhang).
 */
export function bodyPose(path,s,railTop){
  const f=pathAt(path,s+TRUCK),r=pathAt(path,s-TRUCK);
  const dx=f.x-r.x,dz=f.z-r.z,l=Math.hypot(dx,dz)||1,tx=dx/l,tz=dz/l;
  const yf=railTop(f.a,f.d),yr=railTop(r.a,r.d);
  return {x:(f.x+r.x)/2,z:(f.z+r.z)/2,y:(yf+yr)/2,tx,tz,heading:Math.atan2(tx,-tz),pitch:Math.atan2(yf-yr,l),
    front:{x:f.x,z:f.z,y:yf},rear:{x:r.x,z:r.z,y:yr}};
}

/** The ImpactBody the cab meets: key, mass, centre, world velocity and box. */
export function impactBody(id,pose,speed){
  return {key:id,mass:C.mass,x:pose.x,z:pose.z,vx:pose.tx*speed,vz:pose.tz*speed,box:{heading:pose.heading,hl:HALF,hw:HW},
    // (for a walker on its step or holding its grab bar: waterfront/foot-moves)
    y:pose.y,kind:'streetcar',height:C.height};
}

/** Circles of radius half the width along the body axis; they cover the box to within 0.18 m. */
export function footprintCircles(pose,body){
  const n=FOOTPRINT.circles,span=HALF-HW,out=[];
  for(let i=0;i<n;i++){
    const o=-span+2*span*i/(n-1);
    out.push({x:pose.x+pose.tx*o,z:pose.z+pose.tz*o,r:HW,person:false,body});
  }
  return out;
}

/**
 * The streetcar's share of one contact: the opposite impulse's velocity change, split into
 * the part along the rails (applied) and across them (taken by the rails). Signed `along` is
 * in the body's travel direction.
 */
export function railResponse(body,hit){
  const after=bodyAfter(body,hit),dvx=after.vx-body.vx,dvz=after.vz-body.vz;
  const l=Math.hypot(body.vx,body.vz),h=body.box.heading;
  const tx=Math.sin(h),tz=-Math.cos(h);
  return {along:dvx*tx+dvz*tz,across:dvx*-tz+dvz*tx,impulse:Math.hypot(dvx,dvz)*body.mass,speed:l};
}

// Oriented boxes: {x, z, heading, hl, hw}. Separating-axis overlap test with an optional margin.
function axes(b){const s=Math.sin(b.heading),c=Math.cos(b.heading);return [[s,-c],[c,s]];}
function extent(b,ax,az){
  const [[fx,fz],[rx,rz]]=axes(b);
  return Math.abs(fx*ax+fz*az)*b.hl+Math.abs(rx*ax+rz*az)*b.hw;
}
export function boxesOverlap(a,b,margin=0){
  for(const [ax,az] of [...axes(a),...axes(b)]){
    const d=Math.abs((b.x-a.x)*ax+(b.z-a.z)*az);
    if(d>extent(a,ax,az)+extent(b,ax,az)+margin)return false;
  }
  return true;
}

/**
 * How far a car at s may move along its path before the front slice of its body (the
 * first `slice` metres) meets a box, searched up to `reach` metres; Infinity if clear.
 * Vehicles beside the car (touching its side, not its front) are not "ahead".
 * `probes` (from sweepProbes with the same s, step and slice) may be passed to share the
 * swept slices between many boxes in one tick.
 */
export function clearAhead(path,s,box,reach,{slice=2.5,margin=.15,step=.5,probes}={}){
  const list=probes??sweepProbes(path,s,reach,{slice,step});
  if(boxesOverlap(list[0],box,margin))return 0;
  for(let k=1;k<list.length;k++){
    if(!boxesOverlap(list[k],box,margin))continue;
    let lo=(k-1)*step,hi=k*step;
    for(let i=0;i<6;i++){const m=(lo+hi)/2;if(boxesOverlap(probe(path,s,m,slice),box,margin))hi=m;else lo=m;}
    return lo;
  }
  return Infinity;
}
/** The front slice of a car at s moved t metres along its path. */
function probe(path,s,t,slice){
  const front=pathAt(path,s+HALF+t),back=pathAt(path,s+HALF+t-slice);
  const dx=front.x-back.x,dz=front.z-back.z,l=Math.hypot(dx,dz)||1;
  return {x:(front.x+back.x)/2,z:(front.z+back.z)/2,heading:Math.atan2(dx/l,-dz/l),hl:slice/2,hw:HW};
}
/** Front slices every `step` metres from 0 to `reach` (inclusive). */
export function sweepProbes(path,s,reach,{slice=2.5,step=.5}={}){
  const out=[];
  for(let k=0;k*step<=reach+1e-9;k++)out.push(probe(path,s,k*step,slice));
  return out;
}
