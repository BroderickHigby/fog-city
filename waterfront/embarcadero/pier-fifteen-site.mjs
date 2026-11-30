import {nearbyBuildings} from '../../src/sim/world.ts';
import {replaceFootBuilding} from '../foot-building.mjs';
import {sitePoint} from './pier-wing-site.mjs';
import {planPierNineFaceCut} from './pier-nine-south-site.mjs';
import {trackStockRelief,maskEntryRelief} from './pier-entry-relief.mjs';

const north=[-432.77,-581.57],south=[-422.14,-566.24];
const length=Math.hypot(south[0]-north[0],south[1]-north[1]);
export const pierFifteenWing=Object.freeze({
  north,south,length,axis:[(south[0]-north[0])/length,(south[1]-north[1])/length],
  tile:'t-1_-2',building:'201006.0000005',edge:18,roof:11.44,grade:3.55,cap:12.70,
  lower:[[.44,2.20],[2.80,4.75],[5.28,7.24],[9.80,11.70],[12.22,14.22],[14.75,16.74]],
  upper:[[.44,1.62],[2.34,3.52],[4.23,5.34],[6.05,7.27],[9.77,10.95],[11.69,12.81],[13.59,14.69],[15.52,16.61]],
  lowerSill:4.69,lowerHead:7.52,upperSill:9.18,upperHead:10.97,lowerDepth:.23,upperDepth:.34,
  sillNose:.052,plinthNose:.035,
});
const site=pierFifteenWing;
export const pierFifteenPoint=(u,y,out=0)=>sitePoint(site,u,y,out);
// The short setback between the high gate and this wing is a blank stone
// pilaster in the photographs. The left camera sees it squarely across the face.
const returnStart=[-433.45,-581.08],returnLength=Math.hypot(north[0]-returnStart[0],north[1]-returnStart[1]);
export const fifteenReturn={...site,edge:17,north:returnStart,south:north,length:returnLength,
  axis:[(north[0]-returnStart[0])/returnLength,(north[1]-returnStart[1])/returnLength]};
export function planPierFifteenCut(tile,geometry,matrix){
  const wingCut=planPierNineFaceCut(site,tile,geometry,matrix);
  if(!wingCut)return null;
  const returnCut=planPierNineFaceCut(fifteenReturn,tile,geometry,matrix);
  return returnCut?()=>{wingCut();returnCut();}:null;
}
export const mountPierFifteenRelief=tile=>trackStockRelief(tile,geo=>{
  const restoreWing=maskEntryRelief(geo,site,site);
  const restoreReturn=maskEntryRelief(geo,fifteenReturn,site);
  return ()=>{restoreReturn?.();restoreWing?.();};
});

// Join the actual inboard sidewalk at its measured stations. The two lateral
// margins meet the currently streamed local ground without extruding a skirt.
const curb=[[0,5.21,3.618],[1.5,5.19,3.583],[3,5.18,3.554],[4.5,5.16,3.540],[6,5.14,3.549],
  [9,5.11,3.591],[12,5.08,3.620],[15,5.05,3.630],[16.5,5.04,3.634],[length,5.01,3.638]];
const across=[0,.15,.50,.79,1],northGrade=[3.160,3.190,3.258,3.252,3.618],southGrade=[3.351,3.337,3.305,3.279,3.638];
export const pierFifteenApron=curb.map(([u,width,edge],i)=>across.map((t,j)=>{
  const y=i===0?northGrade[j]:i===curb.length-1?southGrade[j]:site.grade+(edge-site.grade)*t;
  return [u,y,-t*width];
}));

// Solve each actual surface triangle once. The ground query only visits one
// longitudinal strip and at most eight planes when the player is on this apron.
const planes=pierFifteenApron.slice(1).map((row,i)=>{
  const prev=pierFifteenApron[i],surfaces=[];
  for(let j=1;j<row.length;j++){
    const [a,b,c,d]=[prev[j-1],row[j-1],row[j],prev[j]];
    for(const [v,w] of [[b,c],[c,d]]){
      const ux=v[0]-a[0],uz=v[2]-a[2],vx=w[0]-a[0],vz=w[2]-a[2],det=ux*vz-uz*vx;
      surfaces.push({a,ux,uz,vx,vz,det,dy0:v[1]-a[1],dy1:w[1]-a[1]});
    }
  }
  return {end:row[0][0],surfaces};
});
export function pierFifteenFloor(x,z){
  const dx=x-north[0],dz=z-north[1];
  if(Math.abs(dx)>17||Math.abs(dz)>21)return null;
  const [ax,az]=site.axis,u=dx*ax+dz*az,localZ=dx*az-dz*ax;
  if(u<0||u>length||localZ>.001||localZ< -5.23)return null;
  const strip=planes.find(row=>u<=row.end);
  for(const {a,ux,uz,vx,vz,det,dy0,dy1} of strip.surfaces){
    const x0=u-a[0],z0=localZ-a[2],s=(x0*vz-z0*vx)/det,t=(ux*z0-uz*x0)/det;
    if(s>=-.000001&&t>=-.000001&&s+t<=1.000001)return a[1]+dy0*s+dy1*t;
  }
  return null;
}

export function pierFifteenFootWorld(world){
  const tile=world.tiles.find(t=>t.tileId===site.tile);
  if(!tile?.buildings.some(b=>b.id===site.building))return world;
  const matches=nearbyBuildings(world,...north,.5);
  if(matches.some(b=>b.id===site.building+'-display-plinth'))return world;
  const building=matches.find(b=>b.id===site.building);
  if(!building)return world;
  const xy=(u,out)=>{const [x,,z]=pierFifteenPoint(u,0,out);return[x,z];};
  function strip(name,left,right,nose,low,top){
    return {...building,id:site.building+'-'+name,underY:low,topY:top,
      footprint:[xy(left,nose),xy(right,nose),xy(right,-.015),xy(left,-.015)]};
  }
  const plinth=strip('display-plinth',0,length,site.plinthNose,0,site.lowerSill-.075);
  const sills=site.lower.map(([l,r],i)=>strip('display-sill-'+i,l-.032,r+.032,site.sillNose,site.lowerSill-.09,site.lowerSill));
  const next=replaceFootBuilding(world,building,[building,plinth,...sills]);
  return {...next,walkableGround:(x,z)=>pierFifteenFloor(x,z)??world.walkableGround?.(x,z)};
}
