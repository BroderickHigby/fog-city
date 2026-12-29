import {clubSandSurface} from './clubs-shore.mjs';
import {housesIn} from '../../src/sim/pack.ts';
// Survey basis: Jefferson Street facade with U east, V inland-to-bay. All Y values are
// metres in the Fog City vertical datum. Roof outlines are from SF's 2025 8 cm orthophoto.
const angle = 9.15 * Math.PI / 180;
export const clubOrigin = [-2448.5,-1345.2], clubAngle = angle;
const C = Math.cos(angle), S = Math.sin(angle);
export const clubWorld = (u,v) => [clubOrigin[0]+u*C-v*S, clubOrigin[1]-u*S-v*C];
export function clubLocal(x,z) {
  const dx=x-clubOrigin[0],dz=z-clubOrigin[1];return [C*dx-S*dz,-S*dx-C*dz];
}
const main='201006.0001236', workshop='201006.0155384', beachShed='201006.0138054';
export const clubSourceIds = new Set([main,workshop,beachShed]);
const rect=(u,s,r,n)=>[[u,s],[r,s],[r,n],[u,n]];
// Each wall closes a real building. The uneven bayside court, steps and ramps remain open.
export const clubParts = [
 ['blue-west',rect(.5,.08,5.6,18.82),9.20,main],
 ['blue-solar',rect(5.58,.1,15.31,17.45),10.73,main],
 ['blue-street',rect(15.28,-1.09,28.12,6.64),12.04,main],
 ['blue-veranda',rect(15.29,6.6,27.55,24.62),10.15,main],
 ['blue-tall-link',rect(27.52,-.89,33.99,30.70),10.93,main],
 ['red-front-hall',rect(33.97,-.82,41.93,17.30),10.55,main],
 ['red-middle-hall',rect(32.25,17.28,42.02,31.02),9.30,main],
 ['red-terrace',rect(32.22,31.00,42.08,43.72),10.25,main],
 ['red-clock',rect(41.60,-1.52,52.81,12.05),10.86,main],
 ['red-main',rect(41.82,12.02,52.24,32.31),10.01,main],
 ['red-boat-room',rect(42.06,32.28,52.12,39.87),8.38,main],
 ['east-annex',[[52.8,1.1],[60.5,1.4],[60.5,3.4],[59.5,4.1],[59.6,12.5],[62,12.6],[62.2,20],[56.2,20.2],[56.1,16],[53.0,16]],7.62,main],
 ['blue-workshop',rect(20.04,33.22,27.58,42.75),8.6,workshop],
 ['blue-beach-house',[[10.2,35.4],[5.7,39.7],[-3.2,30.7],[-3.2,26],[1.4,25.9]],7.52,beachShed],
];
export const clubShopIds=['sf-59693d54220e'];
export const clubYards=[
  [[.2,21.2],[13.6,20.5],[15.4,24.6],[25.3,24.6],[26.6,29.3],[26.8,42.5],[20.,43.8],[12.3,40.7],[8.9,40.4],[-3.,31.1],[-3.2,26.]],
  [[30.0,32.4],[52.4,32.4],[52.2,51.8],[49.1,55.2],[36.1,53.6],[30.9,51.25]]
];
export const clubLaunches=[
  [[10.3,40.32],[-10.26,87.69],2.92,3.8],[[37.75,52.77],[10.01,104.03],3.23,5.75]
];
export function clubFootHeight(x,z){
  if(x< -2490 || x> -2392 || z< -1459 || z> -1362)return null;
  const [u,v]=clubLocal(x,z);
  for(const [a,b,width,landing] of clubLaunches){
    const du=b[0]-a[0],dv=b[1]-a[1],length=Math.hypot(du,dv);
    const t=((u-a[0])*du+(v-a[1])*dv)/(length*length);
    const offset=Math.abs((u-a[0])*dv-(v-a[1])*du)/length;
    if(t>=0 && t<=1 && offset<=(t>=.68&&t<=.85?landing:width)/2)return 3.14-.66*t;
  }
  for(const ring of clubYards){
    let inside=false;
    for(let i=0,j=ring.length-1;i<ring.length;j=i++){
      const [a,b]=ring[i],[c,d]=ring[j];
      if((b>v)!==(d>v) && u<(c-a)*(v-b)/(d-b)+a)inside=!inside;
    }
    if(inside)return 3.14;
  }
  return null;
}
export const cupolas = [[1.4,18.67,2.57,10.03,11.06],[24.16,22.87,2.48,13.53,14.62]];
export const polygon8 = (u,v,r) => Array.from({length:8},(_,i)=>[u+r*Math.cos(i*Math.PI/4+.3927),v+r*Math.sin(i*Math.PI/4+.3927)]);
export function replaceHydeClubsTile(tile) {
  const sources=housesIn(tile,clubSourceIds);if(!sources.length)return tile;
  const buildings=tile.buildings.flatMap(b=>{
    if(!clubSourceIds.has(b.id))return [b];
    const parts=clubParts.filter(part=>part[3]===b.id).map(([name,ring,top])=>({...b,id:'hyde:clubs:'+name,footprint:ring.map(p=>clubWorld(...p)),topY:top}));
    if(b.id===main)parts.push({...b,id:'hyde:clubs:red-projecting-bay',footprint:rect(39.12,39.66,42.40,44.27).map(p=>clubWorld(...p)),baseY:5.49,underY:5.49,topY:10.29});
    if(b.id===main)for(const [i,[u,v,r,eave,top]] of cupolas.entries()) parts.push({...b,id:'hyde:clubs:cupola-'+i,footprint:polygon8(u,v,r).map(p=>clubWorld(...p)),baseY:i?9.92:b.baseY,topY:top,...(i?{underY:9.92}:{})});
    return parts;
  });
  if(!tile.ground)return {...tile,buildings,hydeClubSources:sources};
  const original=tile.ground.surveyedWater;
  function surveyedWater(x,z){
    if(clubFootHeight(x,z)!==null)return false;
    const sand=clubSandSurface(x,z);
    if(sand)return sand.y<0;
    return original?.(x,z)??null;
  }
  return {...tile,buildings,hydeClubSources:sources,ground:{...tile.ground,surveyedWater}};
}
