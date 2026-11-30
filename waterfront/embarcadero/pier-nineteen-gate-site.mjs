import {meshGroundHeight,nearbyBuildings} from '../../src/sim/world.ts';
import {replaceFootBuilding} from '../foot-building.mjs';
import {pier17Cut} from './pier-seventeen-site.mjs';
import {pier19,P19,xy19,local19} from './pier-nineteen-south-site.mjs';
import {maskEntryRelief,trackStockRelief} from './pier-entry-relief.mjs';

// One signed coordinate frame for the entrance and both wings of the bulkhead.
const corners=[[-563.93,-766.97],[-564.57,-766.50],[-555.20,-752.95],[-552.77,-749.80],pier19.north];
const localCorners=corners.map(p=>local19(...p));
const segments=localCorners.slice(1).map((p,i)=>[localCorners[i],p]);
const min=localCorners[0][0];
export const arch19={...pier19,left:-18.85,right:1.38,centre:-8.7,radius:4.38,spring:7.84,grade:3.58,
  towerNorth:-15.51,towerSouth:-2.35,stockMin:min,rear:pier19.run,aisleLeft:-14.50,aisleRight:-2.54,gateTop:6.24,shutterLow:9.48};
const s=arch19;
export const facadeDepth=u=>-1.19-.020*(u-s.centre);
export const gateDepth=u=>.65-.026*(u-s.centre);
export const archRoof=d=>11.616-.037*Math.max(0,d);
export const aisleY=(u,d)=>13.46-.056*Math.abs(u-s.centre)+.003*Math.max(0,d);
export function archCrest(u){
  if(u<=s.towerNorth||u>=s.towerSouth)return 15.20;
  const distance=Math.abs(u-s.centre);
  if(distance<=.79)return 17.59;
  return 17.24-.389*(distance-.79);
}
export const archTopStations=[s.left,s.towerNorth,s.towerNorth+.001,s.centre-.791,s.centre-.79,s.centre+.79,s.centre+.791,s.towerSouth-.001,s.towerSouth,s.right];
export const isTower=u=>u<=s.towerNorth||u>=s.towerSouth;
export const archBack=(u)=>isTower(u)?2.40:.80-.025*(u-s.centre);
export const archSkin=u=>facadeDepth(u)-(isTower(u)?.10:0);
const limits=[p=>p.u-min+.006,p=>.002-p.u,p=>p.d+2.6,p=>s.rear-p.d];
const config={site:s,local:local19,wallSegments:segments,limits};
export function archCut(tile,geo,matrix){
  if(!pier17Cut(tile,geo,matrix,config))return null;
  // The south office also trims one of this parcel's long roof triangles.
  return ()=>pier17Cut(tile,geo,matrix,config)?.();
}
const sampledSides=corners.slice(1).map((b,i)=>{
  const a=corners[i],length=Math.hypot(b[0]-a[0],b[1]-a[1]);
  return {north:a,south:b,length,axis:b.map((v,j)=>(v-a[j])/length)};
});
export const archRelief=tile=>trackStockRelief(tile,geo=>{
  const restore=sampledSides.map(side=>maskEntryRelief(geo,side,s));
  return ()=>{for(const fn of restore.reverse())fn?.();};
});
const clip=n=>Math.max(0,Math.min(1,n));
export function archGrade(u,d,ground){
  const [x,z]=xy19(u,d),h=ground(x,z)+.015;
  const actual=s.grade+.026*Math.max(0,d+1.25);
  return h+(actual-h)*clip((u-min)/.64)*clip((s.right-u)/.68)*clip((d+4.7)/2.8);
}
export function pier19ArchFloor(x,z,ground){
  if(Math.abs(x-pier19.north[0])>22||Math.abs(z-pier19.north[1])>27)return null;
  const [u,d]=local19(x,z);
  if(u<min||u>s.right||d< -4.70||d>gateDepth(u)+.02)return null;
  const f=u<s.left?-.05:facadeDepth(u);
  if(d>f&&(u<s.centre-s.radius||u>s.centre+s.radius))return null;
  return archGrade(u,d,ground);
}
const xy=(u,d)=>xy19(u,d);
export function pier19ArchFootWorld(world){
  const host=nearbyBuildings(world,...corners[1],.44).find(b=>b.id===s.building);
  if(!host)return world;
  const edge=host.footprint.findIndex((p,i)=>Math.hypot(p[0]-corners[0][0],p[1]-corners[0][1])<.032&&Math.hypot(host.footprint[i+1][0]-corners[1][0],host.footprint[i+1][1]-corners[1][1])<.032);
  if(edge<0)return world;
  const ring=host.footprint.slice(),end=ring.findIndex((p,i)=>i>edge&&Math.hypot(p[0]-pier19.north[0],p[1]-pier19.north[1])<.04);
  if(end<0)return world;
  // The accepted wing moved the shared frontage back to the real rear bay.
  const following=local19(...ring[end+1]),hasSouth=Math.abs(following[0])<.04&&Math.abs(following[1]-s.rear)<.04;
  // Preserve edge 13 all the way to its original endpoint before turning
  // inland; otherwise the north wing becomes a diagonal collision surface.
  ring.splice(edge,end-edge+1+(hasSouth?1:0),corners[0],xy(min,s.rear),xy(0,s.rear),...(hasSouth?[]:[pier19.north]));
  const out=[{...host,footprint:ring}];
  function part(id,coords,top,under){
    out.push({...host,id:s.building+'-gateway-'+id,footprint:coords.map(([u,d])=>xy(u,d)),topY:top,...(under==null?{}:{underY:under})});
  }
  const a=s.centre-s.radius,b=s.centre+s.radius;
  const aa=a+.095,bb=b-.095;
  const walk=[[min,-.05],[s.left,-.05],[s.left,archSkin(s.left)-.18],[s.towerNorth,archSkin(s.towerNorth)-.18],
    [s.towerNorth+.002,facadeDepth(s.towerNorth)-.17],[a,facadeDepth(a)-.17],[a,facadeDepth(a)+.17],[aa,gateDepth(aa)-.06],
    [bb,gateDepth(bb)-.06],[b,facadeDepth(b)+.17],[b,facadeDepth(b)-.17],[s.towerSouth-.002,facadeDepth(s.towerSouth)-.17],
    [s.towerSouth,archSkin(s.towerSouth)-.18],[s.right,archSkin(s.right)-.18],[s.right,s.rear],[min,s.rear]];
  part('plinths-and-screen',walk,s.gateTop);
  part('vault',[[a,facadeDepth(a)-.18],[b,facadeDepth(b)-.18],[b,1.17],[a,1.17]],s.spring+.14,s.spring);
  const cuts=[min,s.left,s.aisleLeft,s.aisleRight,0];
  for(let i=1;i<cuts.length;i++)for(let j=0;j<8;j++){
    const l=cuts[i-1],r=cuts[i],e=s.rear*j/8,f=s.rear*(j+1)/8;
    if(l===s.aisleLeft)continue;
    part('flat-'+i+'-'+j,[[l,e],[r,e],[r,f],[l,f]],archRoof((e+f)/2),s.gateTop-.04);
  }
  for(let j=0;j<13;j++){
    const l=s.aisleLeft+(s.aisleRight-s.aisleLeft)*j/13,r=s.aisleLeft+(s.aisleRight-s.aisleLeft)*(j+1)/13;
    part('shed-'+j,[[l,.43],[r,.43],[r,s.rear],[l,s.rear]],aisleY((l+r)/2,s.rear/2),11.60);
  }
  part('north-west-joint',[[min,-.05],[s.left,-.05],[s.left,.24],[min,.24]],s.roof,s.gateTop-.1);
  let id=0;
  for(let i=1;i<archTopStations.length;i++){
    const A=archTopStations[i-1],B=archTopStations[i];if(B-A<.003)continue;
    const n=Math.ceil((B-A)/.18),tower=isTower((A+B)/2),back=u=>tower?2.40:.80-.025*(u-s.centre);
    for(let j=0;j<n;j++){
      const a=A+(B-A)*j/n,b=A+(B-A)*(j+1)/n,m=(a+b)/2,cap=archCrest(m);
      for(const [tag,q,r,top] of [['lip',-.47,-.24,cap-.68],['edge',-.24,-.12,cap-.48],['cap',-.12,null,cap]]){
        part(tag+'-'+id,[[a,archSkin(m)+q],[b,archSkin(m)+q],[b,r==null?back(b):archSkin(m)+r],[a,r==null?back(a):archSkin(m)+r]],top,s.spring+.04);
      }
      id++;
    }
  }
  const result=replaceFootBuilding(world,host,out);
  return {...result,walkableGround:(x,z)=>pier19ArchFloor(x,z,(x,z)=>meshGroundHeight(world,x,z))??world.walkableGround?.(x,z)};
}
