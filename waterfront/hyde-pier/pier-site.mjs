// City of San Francisco, p2025_rgb8cm. The August 2025 Eureka tow postdates
// the aerial. Positions are metres east and south from the Ferry Building.
import {housesIn} from '../../src/sim/pack.ts';

export const PIER_DECK=1.35;
export const HYDE_PIER_SOURCE_IDS=Object.freeze([
  '201006.0169316','201006.0170870','201006.0156624','201006.0164302','201006.0007589','201006.0013763'
]);
const removed=new Set(HYDE_PIER_SOURCE_IDS);
const old=new Map(HYDE_PIER_SOURCE_IDS.map((id,i)=>[id,i]));
function survey(u,v){return [-2484+u/8,-1551+v/8]}
export const gantry={
  center:survey(443.5,260),across:[.832,-.555],out:[-.555,-.832],
  width:8.85,depth:2.25
};
export const streetGate=[[-2387.45,-1369.86],[-2380.64,-1370.83]];
export const feeHuts=[
  [[423,320],[443,309],[466,347],[448,357]].map(p=>survey(...p)),
  [[460,378],[480,363],[501,385],[478,403]].map(p=>survey(...p))
];
export const storageRoof=[[633,460],[668,455],[671,479],[634,484]].map(p=>survey(...p));
export const storeBoats=[
  [652,513,2.12,.67],[658,527,1.48,.65],[667,548,1.50,.53],
  [663,564,1.99,.70],[660,581,1.97,.61],[669,595,1.64,.52]
].map(([u,v,halfLength,halfWidth])=>[...survey(u,v),halfLength,halfWidth]);
export const shops=[
 {id:'boat-shop',ring:[[-2393.47,-1474.55],[-2405.91,-1472.49],[-2399.94,-1435.76],[-2387.46,-1437.75]],wall:5.26,ridge:6.21},
 {id:'shipwright-shop',ring:[[-2386.93,-1437.12],[-2399.25,-1435.01],[-2395.05,-1410.74],[-2383.24,-1412.54]],wall:4.85,ridge:6.05}
];
const ramp=[[-2514.88,-1593.38],[-2506.5,-1584.88]];
export const rampEnds=ramp;
export function hydeRampHeight(x,z){
  const [[ax,az],[bx,bz]]=ramp;
  if(x<ax-1.4||x>bx+1.4||z<az-1.4||z>bz+1.4)return null;
  const dx=bx-ax,dz=bz-az,l=Math.hypot(dx,dz);
  const at=((x-ax)*dx+(z-az)*dz)/(l*l),side=((x-ax)*dz-(z-az)*dx)/l;
  return at>=0&&at<=1&&Math.abs(side)<=.74 ? .46+at*(PIER_DECK-.46):null;
}
export function replaceHydePierTile(tile){
  const sources=housesIn(tile,removed);if(!sources.length)return tile;
  const buildings=tile.buildings.flatMap(b=>{
    if(!removed.has(b.id))return [b];
    const i=old.get(b.id);
    if(i===2||i===3)return [];
    if(i<2)return [{...b,id:'hyde-pier:fee-hut-'+i,footprint:feeHuts[1-i],baseY:PIER_DECK,topY:PIER_DECK+3.2}];
    const s=shops[i-4];return [{...b,id:'hyde-pier:'+s.id,footprint:s.ring,topY:b.baseY+s.ridge}];
  });
  return {...tile,buildings,hydePierSources:sources};
}
