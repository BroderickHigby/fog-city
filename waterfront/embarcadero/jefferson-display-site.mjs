import {nearbyBuildings} from '../../src/sim/world.ts';
import {replaceFootBuilding} from '../foot-building.mjs';
import {pier17Cut} from './pier-seventeen-site.mjs';
import {maskEntryRelief,trackStockRelief} from './pier-entry-relief.mjs';

const north=[-2103.61,-1377.30],south=[-2153.51,-1369.51];
const length=Math.hypot(south[0]-north[0],south[1]-north[1]);
const axis=south.map((v,i)=>(v-north[i])/length);
export const display={building:'201006.0000267',tile:'t-5_-3',north,south,length,axis,
  limits:[34.164,46.107],piers:[34.164,38.256,42.196,46.107],
  door:[39.426,40.999],glassD:.275,doorD:.355,top:10.205,head:7.411,transom:6.143,roof:19.22};
const s=display,[a,b]=s.limits,[ax,az]=axis;
export const displayXY=(u,d)=>[north[0]+ax*u+az*d,north[1]+az*u-ax*d];
export const displayLocal=(x,z)=>[(x-north[0])*ax+(z-north[1])*az,(x-north[0])*az-(z-north[1])*ax];
const slice={site:s,local:displayLocal,wallSegments:[[[0,0],[length,0]]],
  frontLimits:[p=>p.u-a,p=>b-p.u,p=>s.top-p.p.y],limits:[()=>-1],requireRoof:false};
export function displayCut(id,geometry,matrix){
  if(!pier17Cut(id,geometry,matrix,slice))return null;
  return ()=>pier17Cut(id,geometry,matrix,slice)?.();
}
export const displayRelief=group=>trackStockRelief(group,geo=>maskEntryRelief(geo,
  {...s,north:displayXY(a,0),length:b-a},{...s,roof:s.top}));
export const openBays=s.piers.slice(0,-1).map((u,i)=>[u+.14,s.piers[i+1]-.14]);
export function jeffersonDisplayWorld(world){
  const source=nearbyBuildings(world,...displayXY((a+b)/2,1),6).find(x=>x.id===s.building);
  const close=(v,p)=>Math.hypot(v[0]-p[0],v[1]-p[1])<.045;
  const index=source?.footprint.findIndex((v,i,ring)=>close(v,north)&&close(ring[(i+1)%ring.length],south))??-1;
  if(index<0||source.footprint.length!==15)return world;
  const ring=source.footprint.slice(),notches=[];
  for(const [l,r]of openBays){
    notches.push([l,0],[l,s.glassD]);
    if(l<s.door[0]&&s.door[1]<r)notches.push([s.door[0],s.glassD],[s.door[0],s.doorD],[s.door[1],s.doorD],[s.door[1],s.glassD]);
    notches.push([r,s.glassD],[r,0]);
  }
  ring.splice(index+1,0,...notches.map(pt=>displayXY(...pt)));
  const lintel={id:s.building+'-Jefferson-display-upper',footprint:[[a,0],[b,0],[b,s.doorD+.03],[a,s.doorD+.03]].map(pt=>displayXY(...pt)),baseY:s.head,underY:s.head,topY:source.topY};
  return replaceFootBuilding(world,source,[{...source,footprint:ring},lintel]);
}
