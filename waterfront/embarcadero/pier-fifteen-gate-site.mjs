import {meshGroundHeight,nearbyBuildings} from '../../src/sim/world.ts';
import {replaceFootBuilding} from '../foot-building.mjs';
import {sitePoint} from './pier-wing-site.mjs';
import {planPierNineFaceCut,registeredFootEdge} from './pier-nine-south-site.mjs';
import {maskEntryRelief,trackStockRelief} from './pier-entry-relief.mjs';

const north=[-444.10,-595.91],south=[-433.45,-581.08];
const length=Math.hypot(south[0]-north[0],south[1]-north[1]);
export const gate={tile:'t-1_-2',building:'201006.0000005',edge:16,north,south,length,
  axis:[(south[0]-north[0])/length,(south[1]-north[1])/length],roof:11.44,grade:3.55,
  center:length/2,radius:4.51,spring:7.17,leaf:1.15,sideLeaf:.265,bodyDepth:2.58};
export const gatePoint=(u,y,out)=>sitePoint(gate,u,y,out);
const {center,radius}=gate;
export const doors=[[1.05,2.19,gate.sideLeaf],[center-radius,center+radius,gate.leaf],[length-2.19,length-1.05,gate.sideLeaf]];
export const shoulder=3.12;
export function crest(u){const s=Math.min(u,length-u);return s<=shoulder?15.32:15.32+(17.18-15.32)*(s-shoulder)/(center-shoulder);}
export const gateCut=(tile,geo,matrix)=>planPierNineFaceCut(gate,tile,geo,matrix);
export const gateRelief=tile=>trackStockRelief(tile,geo=>maskEntryRelief(geo,gate,gate));
const xy=(u,out)=>{const [x,,z]=gatePoint(u,0,out);return [x,z];};
const clamp=v=>Math.max(0,Math.min(1,v));
// The threshold joins the terrain before reaching the public sidewalk, with
// flush lateral borders against the unmodified wings. All three bays share it.
export function gateGrade(u,out,ground){
  const [x,z]=xy(u,out),terrain=ground(x,z);
  return terrain+.012+(gate.grade-terrain-.012)*clamp(Math.min(u,length-u)/.85)*clamp((3.65-out)/2.9);
}
export function gateFloor(x,z,ground){
  const dx=x-north[0],dz=z-north[1],a=gate.axis;
  if(Math.abs(dx)>16||Math.abs(dz)>22)return null;
  const u=dx*a[0]+dz*a[1],out=-dx*a[1]+dz*a[0];
  return u<0||u>length||out< -gate.leaf-.025||out>3.65?null:gateGrade(u,out,ground);
}
export function gateFootWorld(world){
  const b=nearbyBuildings(world,...north,.45).find(b=>b.id===gate.building);
  const edge=registeredFootEdge(b,gate);
  if(edge<0)return world;
  const ring=b.footprint.slice(),jambs=[],pieces=[];
  const rect=(a,c,front,back)=>[xy(a,front),xy(c,front),xy(c,back),xy(a,back)];
  // The closed door frames and the paired stone bases are solid at the faces
  // actually drawn; the entire vaulted mouth stays accessible up to its glass.
  const profile=[[0,-.07],[doors[0][0],-.07],[doors[0][0],gate.sideLeaf-.074],[doors[0][1],gate.sideLeaf-.074],[doors[0][1],-.07],
    [center-radius-1.06,-.07],[center-radius-.985,-.14],[center-radius-.89,-.15],[center-radius-.49,-.073],
    [center-radius-.23,-.175],[center-radius-.12,-.188],[center-radius,-.097],[center-radius,.23],
    [center-radius+.115,.58],[center-radius+.19,gate.leaf-.05]];
  const mirror=profile.map(([u,d])=>[length-u,d]).reverse();
  for(const [u,d] of [...profile,...mirror])jambs.push(xy(u,-d));
  for(const [l,r,d] of doors)pieces.push({...b,id:b.id+'-gate-head-'+l,underY:d===gate.leaf?gate.spring:6.15,
    footprint:rect(l,r,0,-d+.04)});
  ring.splice(edge+1,0,...jambs);
  for(let u=0;u<length;u+=.23){
    const r=Math.min(length,u+.23);
    pieces.push({...b,id:b.id+'-gate-roof-'+pieces.length,underY:gate.roof-.01,
      footprint:rect(u,r,.04,-gate.bodyDepth),topY:crest((u+r)/2)});
  }
  const next=replaceFootBuilding(world,b,[{...b,footprint:ring},...pieces]);
  return {...next,walkableGround:(x,z)=>gateFloor(x,z,(x,z)=>meshGroundHeight(world,x,z))??world.walkableGround?.(x,z)};
}
