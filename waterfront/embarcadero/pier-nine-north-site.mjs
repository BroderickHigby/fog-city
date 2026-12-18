import {nearbyBuildings} from '../../src/sim/world.ts';
import {replaceFootBuilding} from '../foot-building.mjs';
import {sitePoint} from './pier-wing-site.mjs';
import {maskEntryRelief,trackStockRelief} from './pier-entry-relief.mjs';
import {planPierNineFaceCut,registeredFootEdge} from './pier-nine-south-site.mjs';

const north=[-389.26,-520.25], south=[-381.08,-508.51];
const length=Math.hypot(south[0]-north[0],south[1]-north[1]);
export const pierNineNorth=Object.freeze({
  tile:'t-1_-2',building:'201006.0000077',edge:7,north,south,length,roof:12.04,corniceY:12.47,
  axis:[(south[0]-north[0])/length,(south[1]-north[1])/length],
  windows:[[2.80,4.60],[6.00,7.80]],door:[11.20,13.00],pilasters:[[0,1.47],[8.70,10.20]],
  sashColors:[0xd4dad6,0x595e5b,0xc0c8c9,0xdce3e2],lowerBacking:0xcbd0c7,
  grade:3.50,stepY:3.65,stepOut:.48,sill:4.80,head:9.00,rustBase:1.85,doorDepth:.42,windowDepth:.27,
});
const site=pierNineNorth;
export const northPoint=(u,y,out=0)=>sitePoint(site,u,y,out);
export const planPierNineNorthCut=(tile,geo,matrix)=>planPierNineFaceCut(site,tile,geo,matrix);
export const mountPierNineNorthRelief=tile=>trackStockRelief(tile,geo=>maskEntryRelief(geo,site,site,site.roof-.7));

// Surveyed edge of the street sidewalk. Its elevation varies along the block.
const pavementSections=[[0,5.24,3.672],[1.4,5.23,3.686],[3.7,5.21,3.696],[6.9,5.19,3.603],
  [9.5,5.17,3.561],[11.2,5.15,3.492],[13.075,5.14,3.404],[length,5.13,3.346]];
const across=[0,.15,.5,.81,1];
// The municipal apron stops at both parcel returns. Tie its ends to the surveyed
// terrain and its roadward edge to the existing raised sidewalk, without adding
// paving to the adjacent wharf or to the central portal's separate approach.
const northEnd=[3.218,3.365,3.348,3.314,3.672],southEnd=[2.795,2.807,2.865,2.928,3.346];
export const pavingGrid=pavementSections.map(([u,width,edgeY],i)=>across.map((t,j)=>{
  const y=i===0?northEnd[j]:i===pavementSections.length-1?southEnd[j]:site.grade+(edgeY-site.grade)*t;
  return [u,y,-width*t];
}));

export function northFloor(x,z){
  const dx=x-north[0],dz=z-north[1];
  if(Math.abs(dx)>15||Math.abs(dz)>17)return null;
  const [ax,az]=site.axis,u=dx*ax+dz*az,out=dz*ax-dx*az;
  if(u<0||u>length)return null;
  const [l,r]=site.door;
  if(u>=l-.065&&u<=r+.065&&out>=-site.doorDepth&&out<=site.stepOut)return site.stepY;
  if(out<0)return null;
  for(let i=1;i<pavingGrid.length;i++){
    const prev=pavingGrid[i-1],next=pavingGrid[i];
    if(u>next[0][0])continue;
    const along=(u-prev[0][0])/(next[0][0]-prev[0][0]);
    for(let j=1;j<across.length;j++){
      const [a,b,c,d]=[prev[j-1],next[j-1],next[j],prev[j]];
      const upper=-(d[2]+(c[2]-d[2])*along);
      if(out>upper+.00001)continue;
      const inner=-(a[2]+(b[2]-a[2])*along),diagonal=along*(b[2]-c[2]),rise=out-inner;
      if(rise<=diagonal)return a[1]+along*(b[1]-a[1])+rise*(c[1]-b[1])/(b[2]-c[2]);
      return a[1]+along*(c[1]-a[1])+(rise-diagonal)*(d[1]-a[1])/(a[2]-d[2]);
    }
    return null;
  }
  return null;
}

const xy=(u,out)=>{const [x,,z]=northPoint(u,0,out);return [x,z];};
export function pierNineNorthFootWorld(world){
  const tile=world.tiles.find(t=>t.tileId===site.tile);
  if(!tile?.buildings.some(b=>b.id===site.building))return world;
  const original=nearbyBuildings(world,...north,.35).find(b=>b.id===site.building), edge=registeredFootEdge(original,site);
  if(edge<0)return world;
  const [l,r]=site.door,leaf=-site.doorDepth+.045,mid=(l+r)/2,footprint=original.footprint.slice();
  const corners=[];
  for(const [a,b] of site.pilasters){
    if(a>0)corners.push(xy(a,0));
    corners.push(xy(a,.073),xy(b,.073),xy(b,0));
  }
  corners.push(xy(l,0),xy(l,-site.doorDepth+.11),xy(l+.055,-site.doorDepth+.11),xy(l+.055,leaf),
    xy(r-.055,leaf),xy(r-.055,-site.doorDepth+.11),xy(r,-site.doorDepth+.11),xy(r,0));
  footprint.splice(edge+1,0,...corners);
  function projection(key,a,b,top,bottom,outer,inner){
    return {...original,id:site.building+'-north-'+key,underY:bottom,topY:top,
      footprint:[xy(a,outer),xy(b,outer),xy(b,inner),xy(a,inner)]};
  }
  const sills=site.windows.map(([a,b],i)=>projection('sill-'+i,a-.04,b+.04,site.sill,site.sill-.085,.044,0));
  const jambs=[mid-.103,mid+.103].map((u,i)=>projection('pull-'+i,u-.014,u+.014,site.stepY+1.12,site.stepY+.84,leaf+.064,leaf));
  const head=projection('transom',l,r,site.head,site.stepY+2.28,-site.windowDepth+.045,leaf);
  const next=replaceFootBuilding(world,original,[{...original,footprint},head,...sills,...jambs]);
  return {...next,walkableGround:(x,z)=>northFloor(x,z)??world.walkableGround?.(x,z)};
}
