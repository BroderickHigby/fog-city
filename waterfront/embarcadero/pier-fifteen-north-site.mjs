import {meshGroundHeight,nearbyBuildings} from '../../src/sim/world.ts';
import {replaceFootBuilding} from '../foot-building.mjs';
import {sitePoint} from './pier-wing-site.mjs';
import {planPierNineFaceCut,registeredFootEdge} from './pier-nine-south-site.mjs';
import {trackStockRelief,maskEntryRelief} from './pier-entry-relief.mjs';

const north=[-454.18,-611.86],south=[-443.35,-596.46];
const length=Math.hypot(south[0]-north[0],south[1]-north[1]);
export const northWing={north,south,length,axis:[(south[0]-north[0])/length,(south[1]-north[1])/length],
  tile:'t-1_-2',building:'201006.0000005',edge:14,roof:11.44,grade:3.55,cap:12.61,
  lower:[[1.95,3.93],[4.52,6.39],[7.07,8.97],[11.54,13.47],[14.09,15.88],[16.66,18.36]],
  upper:[[1.96,3.09],[3.92,5.08],[5.90,7.07],[7.84,8.97],[11.54,12.68],[13.45,14.61],[15.36,16.50],[17.19,18.36]],
  lowerSill:4.59,lowerHead:7.39,upperSill:9.06,upperHead:10.81,lowerDepth:.23,upperDepth:.34,
  sillNose:.052,plinthNose:.035};
const s=northWing;
export const northWingPoint=(u,y,out)=>sitePoint(s,u,y,out);
// Traverse the west face to the northwest corner, then along edge 13 and
// back around the short edge 12 until it meets the original diagonal shed.
const toLocal=([x,z])=>[(x-north[0])*s.axis[0]+(z-north[1])*s.axis[1],(x-north[0])*s.axis[1]-(z-north[1])*s.axis[0]];
const plan=[south,north,[-448.34,-615.74],[-447.77,-614.99],[-426.66,-619.88]].map(toLocal);
const normals=plan.slice(1).map(([u,d],i)=>{
  const dx=u-plan[i][0],dz=d-plan[i][1],n=Math.hypot(dx,dz);return [dz/n,-dx/n];
});
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1];
export const northCornicePath=plan.slice(0,4).map((p,i)=>{
  if(i===0)return {p,offset:normals[0]};
  const before=normals[i-1],after=normals[i];
  if(i===3){
    // Cut the end of the return on the actual plane of unmodified edge 11.
    const along=[-before[1],before[0]],k=dot(before,after)/dot(along,after);
    return {p,offset:[before[0]-along[0]*k,before[1]-along[1]*k]};
  }
  const scale=1+dot(before,after);
  return {p,offset:[(before[0]+after[0])/scale,(before[1]+after[1])/scale]};
});
export const cornicePoint=(row,d,y)=>[row.p[0]+d*row.offset[0],y,row.p[1]+d*row.offset[1]];
const apronStrip=(i,d,e)=>{
  const corners=[[i,d],[i+1,d],[i+1,e],[i,e]];
  return corners.map(([j,v])=>{
    const [u,,z]=cornicePoint(northCornicePath[j],v,0);
    return xy(u,-z);
  });
};
export const cutNorthWing=(tile,geo,matrix)=>planPierNineFaceCut(s,tile,geo,matrix);
export const northWingRelief=tile=>trackStockRelief(tile,geo=>maskEntryRelief(geo,s,s));
const xy=(u,out)=>{const [x,,z]=northWingPoint(u,0,out);return[x,z];};
const rect=(l,r,a,b)=>[xy(l,a),xy(r,a),xy(r,b),xy(l,b)];
const clamp=t=>Math.max(0,Math.min(1,t));
export function northApronGrade(u,out,ground){
  const [x,z]=xy(u,out),h=ground(x,z);
  return h+.009+(s.grade-h-.009)*clamp(Math.min(u,length-u)/1.15)*clamp((4.76-out)/3.50);
}
export function northApronFloor(x,z,ground){
  const dx=x-north[0],dz=z-north[1];
  if(Math.abs(dx)>17||Math.abs(dz)>22)return null;
  const u=dx*s.axis[0]+dz*s.axis[1],out=-dx*s.axis[1]+dz*s.axis[0];
  return u<0||u>s.length||out<-.09||out>4.76?null:northApronGrade(u,out,ground);
}
export function northWingFootWorld(world){
  const matches=nearbyBuildings(world,...north,.6);
  if(matches.some(b=>b.id===s.building+'-north-display-base'))return world;
  const building=matches.find(b=>b.id===s.building);
  if(registeredFootEdge(building,s)<0)return world;
  function piece(suffix,footprint,low,high){return {...building,id:s.building+'-north-display-'+suffix,footprint,underY:low,topY:high};}
  // This side is a continuous raised sill, with no exterior pedestrian door.
  const base=piece('base',rect(0,length,s.plinthNose,-.04),0,s.lowerSill-.075);
  const sills=s.lower.map(([l,r],i)=>piece('sill-'+i,rect(l-.032,r+.032,s.sillNose,-.02),s.lowerSill-.09,s.lowerSill));
  const heads=[];
  for(let i=0;i<northCornicePath.length-1;i++){
    const add=(name,d,e,top)=>heads.push(piece('parapet-'+i+'-'+name,apronStrip(i,d,e),s.roof-.012,top));
    add('outer-course',-.244,-.14,s.cap-.67);
    add('coping',-.14,.30,s.cap);
    add('back',.30,.315,s.cap-.09);
    for(let j=0;j<8;j++){
      const d=.315+.325*j/8,e=.315+.325*(j+1)/8;
      const y=s.roof+.012+.245*(1-(j+.5)/8);
      add('flashing-'+j,d,e,y);
    }
  }
  const next=replaceFootBuilding(world,building,[building,base,...heads,...sills]);
  return {...next,walkableGround:(x,z)=>northApronFloor(x,z,(x,z)=>meshGroundHeight(world,x,z))??world.walkableGround?.(x,z)};
}
