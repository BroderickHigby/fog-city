import {nearbyBuildings} from '../../src/sim/world.ts';
import {replaceFootBuilding} from '../foot-building.mjs';
import {pier17Cut} from './pier-seventeen-site.mjs';
import {maskEntryRelief,trackStockRelief} from './pier-entry-relief.mjs';

const north=[-2247.39,-1354.74],south=[-2295.73,-1346.55];
const length=Math.hypot(south[0]-north[0],south[1]-north[1]);
const axis=south.map((v,i)=>(v-north[i])/length);
export const cannery={building:'201006.0000437',tile:'t-5_-3',north,south,length,axis,start:0,end:23.80,roof:21.45,
  oriels:[[.48,3.30],[8.23,11.05],[20.13,23.02]],orielFront:-.67,orielTop:17.95,orielBottom:13.92,
  // The public windows have low kicks. The shallow display cases are above solid masonry.
  entry:[10.75,12.58,.54],arch:[15.45,17.20,1.15],shop:[1.62,5.44,.27],case:[7.42,8.42,.21]};
const s=cannery,[ax,az]=axis;
export const canneryXY=(u,d)=>[north[0]+ax*u+az*d,north[1]+az*u-ax*d];
export const canneryLocal=(x,z)=>[(x-north[0])*ax+(z-north[1])*az,(x-north[0])*az-(z-north[1])*ax];
const slice={site:s,local:canneryLocal,wallSegments:[[[0,0],[length,0]]],frontLimits:[v=>v.u+.002,v=>s.end-v.u],limits:[()=>-1],requireRoof:false};
export function canneryCut(id,geometry,matrix){
  if(!pier17Cut(id,geometry,matrix,slice))return null;
  return ()=>pier17Cut(id,geometry,matrix,slice)?.();
}
export const canneryRelief=group=>trackStockRelief(group,geo=>maskEntryRelief(geo,{...s,length:s.end},s));
export function canneryWorld(world){
  const host=nearbyBuildings(world,...canneryXY(11.9,2),6).find(b=>b.id===s.building);
  const close=(p,v)=>Math.hypot(p[0]-v[0],p[1]-v[1])<.04;
  const i=host?.footprint.findIndex((v,j,r)=>close(v,north)&&close(r[(j+1)%r.length],south))??-1;
  if(i<0||host.footprint.length!==64)return world;
  const ring=host.footprint.slice(),notches=[];
  for(const [l,r,d]of [s.shop,s.entry,s.arch])notches.push([l,0],[l,d],[r,d],[r,0]);
  ring.splice(i+1,0,...notches.map(pt=>canneryXY(...pt)));
  const parts=[{...host,footprint:ring}];
  function above(name,l,r,front,rear,low,high){
    parts.push({id:s.building+'-jefferson-'+name,footprint:[[l,front],[r,front],[r,rear],[l,rear]].map(pt=>canneryXY(...pt)),baseY:low,underY:low,topY:high});
  }
  for(const [l,r,d]of [s.shop,s.entry,s.arch])above('lintel-'+l,l,r,0,d+.012,7.84,host.topY);
  for(const [l,r]of s.oriels)above('oriel-'+l,l,r,s.orielFront,0,s.orielBottom,s.orielTop);
  for(const center of [5.25,17.12])above('crest-'+center,center-.91,center+.91,-.05,.18,20.62,21.77);
  return replaceFootBuilding(world,host,parts);
}
