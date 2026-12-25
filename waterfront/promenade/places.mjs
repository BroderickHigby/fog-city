// Where people may be on the waterfront drive. Pure and deterministic: no three.js, DOM or clock.
//
// Lanes follow the route owner's raised curb strip (curbs.mjs: 2.35 m wide, its top 0.385 m above
// the collider ground) and, at the Ferry Building, the lower plaza between that strip and the
// arcade. Each side of the route is a "frame": the route centreline resampled every 0.5 m with
// the same smoothed normal curbs.mjs uses, so a lane offset never jumps at a polyline vertex.
// A position on a frame is (s, u): s along the route, u metres outward from the road's edge.
//
// Areas are real public sidewalks the route passes (the strip exists there in the data):
//  - ferry: The Embarcadero, bay side, from the Ferry Building north ~680 m (Herb Caen Way),
//    with the plaza in front of the Ferry Building and its Tuesday/Thursday/Saturday farmers
//    market tents (Foodwise: stalls along the front of the building on the Embarcadero).
//  - wharf: Beach St at Fisherman's Wharf, both sides.
//  - marina: Marina Blvd, Marina Green side.
// Nothing here is a storefront: the market is canopies and tables only.
import {pathPoint} from '../../src/sim/roads.ts';
import {meshGroundHeight,circleBlockedBand,groundWater} from '../../src/sim/world.ts';
import {propsNear} from '../../src/sim/props.ts';
import {CURB_BASE_LIFT} from '../curbs.mjs';
import {BIKE_LANE} from '../street-repairs/sites.mjs';

export const STRIP_WIDTH=2.35;
export {CURB_BASE_LIFT as STRIP_TOP};
/** Rendered surfaces above the collider ground (raycast in the integrated scene, 2026-12-25): shoes stand where the tires do, and on the paint of the green bike lane. */
export const ROAD_TOP=CURB_BASE_LIFT,JUNCTION_TOP=CURB_BASE_LIFT,PAINT_TOP=BIKE_LANE.liftGreen,PLAZA_TOP=0;
/** Lateral band a walker's centre keeps on the strip: body radius plus a margin from each edge. */
export const STRIP_BAND=[.38,1.97];
const STEP=.5,SMOOTH=4;

// `busy`: on a computer one more person for this many metres of each sidewalk (crowd.mjs options.busy).
export const AREAS=Object.freeze([
  {id:'ferry',label:'Ferry Building, The Embarcadero',s:[18,688.2734],busy:5,sides:[1],walkers:64,joggers:.07,dogs:1,
    plaza:{s:[27,344],walkers:22},market:[[128,166],[258,296]],pigeons:[[140,7],[232,6],[300,5]]},
  // (route metres after the Embarcadero's median joins of 2026-11-29, embarcadero/junctions.mjs
  // MEDIAN_JOGS: the north route is 22.5 m shorter past North Point St; each place is where it was)
  {id:'wharf',label:"Fisherman's Wharf, Beach St",s:[2205.16,2635.16],busy:6,sides:[1,-1],walkers:44,joggers:.03,dogs:1},
  {id:'marina',label:'Marina Green, Marina Blvd',s:[4685.16,5800.16],busy:9,sides:[1,-1],walkers:34,joggers:.4,dogs:3,extra:{walkers:60,dogs:7}},
  {id:'piers',label:'Embarcadero piers',s:[692,1413.36],busy:6,sides:[1],walkers:37,joggers:.12,dogs:1},
  {id:'north-piers',label:'Northern Embarcadero promenade',s:[1422.71,2192.5],busy:6,sides:[1],walkers:50,joggers:.08,dogs:1},
  {id:'mason',label:'Mason Street at the Wharf',s:[2644.5,2842.5],busy:7,sides:[1,-1],walkers:21,joggers:.03},
  {id:'bay',label:'Bay Street',s:[2853.5,3867.5],busy:10,sides:[1,-1],walkers:56,joggers:.06,dogs:2},
  {id:'fort',label:'Bay Street and Laguna at Fort Mason',s:[3878.5,4674.5],busy:10,sides:[1,-1],walkers:40,joggers:.15,dogs:2},
  {id:'gate',label:'Marina Green to Marina Gate',s:[5806.5,6191.5],busy:9,sides:[1],walkers:19,joggers:.36,dogs:1,extra:{walkers:15,dogs:3}},
  {id:'crissy',label:'Crissy Field on Mason Street',s:[6207.5,7025.5],busy:10,sides:[1,-1],walkers:32,joggers:.43,dogs:3,extra:{walkers:38,dogs:5}},
]);

// Southbound districts use their surveyed junctions so a longer road segment also
// has room for more people. Both carriageway sidewalks can furnish a hail.
export function southWalks(route) {
  const [,rincon,harbor]=route.districts;
  return [
    {id:'ferry-south',s:[12,rincon.s-50],walkers:40,joggers:.10,dogs:1},
    {id:'rincon',s:[rincon.s-45,harbor.s-50],walkers:40,joggers:.18,dogs:2},
    {id:'south-beach',s:[harbor.s-45,route.length-290],walkers:34,joggers:.19,dogs:2},
    {id:'ballpark',s:[route.length-280,route.length-10],walkers:27,joggers:.06},
  ].map(area=>({...area,busy:7,sides:[1,-1]}));
}

/** A frame: one side of the route between s0 and s1, sampled every STEP metres. */
export function makeFrame(route,s0,s1,side){
  s0=Math.max(0,s0);s1=Math.min(route.length,s1);
  const n=Math.max(2,Math.floor((s1-s0)/STEP)+1);
  const cx=new Float64Array(n),cz=new Float64Array(n),nx=new Float64Array(n),nz=new Float64Array(n),hw=new Float64Array(n);
  for(let i=0;i<n;i++){
    const s=s0+i*STEP,p=pathPoint(route.path,s),a=pathPoint(route.path,Math.max(0,s-SMOOTH)),b=pathPoint(route.path,Math.min(route.length,s+SMOOTH));
    let dx=b.x-a.x,dz=b.z-a.z,l=Math.hypot(dx,dz);
    if(l<1e-6){dx=p.tx;dz=p.tz;l=1;}
    cx[i]=p.x;cz[i]=p.z;nx[i]=-dz/l*side;nz[i]=dx/l*side;hw[i]=route.street(s).width/2;
  }
  return {s0,s1:s0+(n-1)*STEP,side,n,cx,cz,nx,nz,hw};
}
/** World point of (s, u) on a frame, with the unit along-direction (+s) and outward normal. */
export function framePoint(f,s,u,out={}){
  // (inlined interpolation, no per-call objects: the crowd calls this thousands of times a tick)
  const t=Math.min(f.n-1-1e-9,Math.max(0,(s-f.s0)/STEP)),i=Math.floor(t),k=t-i,j=i+1;
  const nx=f.nx[i]+(f.nx[j]-f.nx[i])*k,nz=f.nz[i]+(f.nz[j]-f.nz[i])*k,l=Math.hypot(nx,nz)||1,off=f.hw[i]+(f.hw[j]-f.hw[i])*k+u;
  out.x=f.cx[i]+(f.cx[j]-f.cx[i])*k+nx/l*off;out.z=f.cz[i]+(f.cz[j]-f.cz[i])*k+nz/l*off;
  // Along +s is the outward normal turned back a quarter (it is the right normal for side +1).
  out.nx=nx/l;out.nz=nz/l;out.tx=f.side>0?out.nz:-out.nz;out.tz=f.side>0?-out.nx:out.nx;
  return out;
}
/** framePoint(f,s,0) of every sample: x, z and the outward normal, four numbers each. */
function samplePoints(f){
  const out=new Float64Array(f.n*4),p={};
  for(let i=0;i<f.n;i++){framePoint(f,f.s0+i*STEP,0,p);out[i*4]=p.x;out[i*4+1]=p.z;out[i*4+2]=p.nx;out[i*4+3]=p.nz;}
  return out;
}
/** Nearest (s, u) on a frame to a world point, searched within `window` metres of `hint`. */
export function frameProject(f,x,z,hint,window=6){
  let lo=0,hi=f.n-1;
  if(Number.isFinite(hint)){lo=Math.max(0,Math.floor((hint-window-f.s0)/STEP));hi=Math.min(f.n-1,Math.ceil((hint+window-f.s0)/STEP));}
  let best=Infinity,bs=f.s0;
  // (the samples' own points are kept: each of some 2,000 trees and lamps is compared with every sample of its frame)
  const p={},at=f.samples??=samplePoints(f);
  for(let i=lo;i<=hi;i++){
    const s=f.s0+i*STEP,k=i*4;
    const dx=x-at[k],dz=z-at[k+1],nx=at[k+2],nz=at[k+3],along=dx*(f.side>0?nz:-nz)+dz*(f.side>0?-nx:nx),u=dx*nx+dz*nz;
    // Mostly the along error; the lateral term breaks ties where a frame bends back near itself.
    const score=along*along+.05*u*u;
    if(score<best){best=score;bs=s+Math.max(-STEP,Math.min(STEP,along));}
  }
  bs=Math.max(f.s0,Math.min(f.s1,bs));framePoint(f,bs,0,p);
  return {s:bs,u:(x-p.x)*p.nx+(z-p.z)*p.nz};
}

/** The apron behind the Ferry curb slopes back to the plaza even where the curb contact is zero. */
export function makeSurface(world,curbs,curbTop,apronHeight,deckHeight){
  return function surface(x,z,base=PLAZA_TOP){
    const apron=apronHeight?.(x,z);
    if(apron!=null)return curbTop?.(x,z)??apron;
    const g=meshGroundHeight(world,x,z),c=curbs.contact(x,z);
    if(c>0)return curbTop?.(x,z)??g+CURB_BASE_LIFT+c;
    // Wheel contact only measures rises above the curb base. On the shallow
    // edge of the Ferry deck that leaves up to 22.5 cm of paving unreported.
    const floor=g+base;
    const deck=deckHeight?.(x,z);
    return deck!=null&&deck>floor&&deck<=g+CURB_BASE_LIFT?deck:floor;
  };
}

/** Building, water or a solid band at body height. */
export function solidAt(world,x,z,r=.3){
  if(groundWater(world,x,z))return true;
  const g=meshGroundHeight(world,x,z);
  return circleBlockedBand(world,x,z,r,g+.3,g+2);
}

/**
 * Runs of continuous strip along a frame: [s0, s1] pairs where the whole walking band is raised.
 * Gaps between runs are junction mouths (crossings) or the strip's breaks at street joints.
 */
export function stripRuns(f,curbs,s0=f.s0,s1=f.s1,world){
  const runs=[],p={};let cur=null;
  const close=()=>{if(cur&&cur[1]-cur[0]>=6)runs.push([cur[0]+.4,cur[1]-.4]);cur=null;};
  for(let s=s0;s<=s1;s+=.5){
    let on=true;
    for(const u of [STRIP_BAND[0]-.12,.8,1.2,1.6,STRIP_BAND[1]+.12]){
      framePoint(f,s,u,p);
      if(curbs.contact(p.x,p.z)<.13||(world&&solidAt(world,p.x,p.z,.3))){on=false;break;}
    }
    if(on&&!cur)cur=[s,s];if(on)cur[1]=s;
    if(!on)close();
  }
  close();
  return runs;
}

/** Clear plaza band beyond the strip at s: [u0, u1] free of buildings and water, or null. */
export function plazaBand(f,world,s){
  const p={};let w=0;
  for(let u=STRIP_WIDTH+.4;u<STRIP_WIDTH+40;u+=.5){
    let free=true;
    for(const ds of [-2.5,0,2.5]){framePoint(f,s+ds,u,p);if(solidAt(world,p.x,p.z,.35)){free=false;break;}}
    if(!free)break;w=u;
  }
  const u0=STRIP_WIDTH+.9,u1=Math.min(w-.9,STRIP_WIDTH+18);
  return u1-u0>=2.4?[u0,u1]:null;
}

/**
 * Static obstacles near a frame, in frame coordinates: the world's street props (trees, signals,
 * signs, lamps from the street data) plus any extra circles (the route owner's lamps and palms).
 */
export function frameObstacles(f,world,extra=[]){
  const seen=new Set(),out=[];
  let x0=Infinity,z0=Infinity,x1=-Infinity,z1=-Infinity;
  for(let i=0;i<f.n;i++){
    const pad=f.hw[i]+STRIP_WIDTH+22;
    x0=Math.min(x0,f.cx[i]-pad);x1=Math.max(x1,f.cx[i]+pad);
    z0=Math.min(z0,f.cz[i]-pad);z1=Math.max(z1,f.cz[i]+pad);
  }
  const add=(x,z,r,kind)=>{
    if(x<x0||x>x1||z<z0||z>z1)return;
    const key=Math.round(x*10)+','+Math.round(z*10);if(seen.has(key))return;seen.add(key);
    const q=frameProject(f,x,z);
    const p=framePoint(f,q.s,q.u,{});
    if(Math.hypot(p.x-x,p.z-z)>.6||q.u<-1.5||q.u>STRIP_WIDTH+20)return;
    out.push({s:q.s,u:q.u,r,kind,x,z});
  };
  const p={};
  for(let s=f.s0;s<=f.s1;s+=8){
    framePoint(f,s,STRIP_WIDTH/2,p);
    for(const prop of propsNear(world,p.x,p.z,14))add(prop.x,prop.z,prop.r,prop.kind);
  }
  for(const c of extra)add(c.x,c.z,c.r,c.kind??'fixture');
  out.sort((a,b)=>a.s-b.s||a.u-b.u);
  return out;
}
