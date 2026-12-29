// SF's 2010 roof outlines, checked against the 2025 city ortho and the Port's
// Embarcadero Historic District nomination, section 7, pp. 89–90. All dimensions
// are in the game's Ferry Building metre frame. Shed C burned in May 2020.
import {housesIn} from '../../src/sim/pack.ts';

export const sourceIds = {
  A:'201006.0000164', B:'201006.0000166', C:'201006.0000150',
  D:'201006.0000201', formerTower:'201006.0000201-tower'
};
export const deck=1.55, recessDepth=5.8, recessWidth=7.15, doorHead=8.00;
// The DEM apron reaches 2.50 m across the centre of the museum portal.
// The separately supported outshore pier and its gangways remain at deck level.
export const museumSill=2.55;
export const outlines={
  A:[[-1991.19,-1525.22],[-1930.24,-1523.21],[-2083.98,-1651.77],[-2108.02,-1622.75]],
  B:[[-2091.03,-1529.79],[-2030.14,-1527.59],[-2186.02,-1655.82],[-2209.68,-1626.5]],
  D:[[-2314.46,-1743.88],[-2349.57,-1773.71],[-2367.15,-1754.39],[-2293.12,-1693.72],[-2291.13,-1696.27],[-2218.86,-1636],[-2206.75,-1649.94],[-2195.08,-1664.88],[-2233.65,-1696.44]]
};
export function frontFrame(ring){
  const [[a,b],[c,d]]=ring,length=Math.hypot(c-a,d-b),ux=(c-a)/length,uz=(d-b)/length;
  return {width:length,point:(x,y,inside=0)=>[(a+c)/2+ux*x+uz*inside,y,(b+d)/2+uz*x-ux*inside]};
}
const worldXZ=([x,,z])=>[x,z];
const dScale=Math.hypot(.7678,.6407);
export function dPoint(s,y,v){
  const ds=s-8.37,dv=v-10.11;
  return [-2218.86+(-.7678*ds+.6407*dv)/dScale,y,-1636+(-.6407*ds-.7678*dv)/dScale];
}
export function dCoordinates(x,z){
  const dx=x+2218.86,dz=z+1636;
  return [8.37+(-.7678*dx-.6407*dz)/dScale,10.11+(.6407*dx-.7678*dz)/dScale];
}
export const dLookout=[[185.1,7.9],[194.8,7.9],[194.8,19.7],[186.9,19.7],[185.1,18.15]];
const names=new Map(Object.entries(sourceIds).map(([k,v])=>[v,k]));
export const SHED_SOURCES=new Set(names.keys());
export function replacePier45ShedsTile(tile){
  const original=housesIn(tile,SHED_SOURCES);
  if(!original.length)return tile;
  const point=frontFrame(outlines.A).point;
  const notch=[[-recessWidth,0],[-recessWidth,recessDepth],[-.09,recessDepth],[-.09,0]].map(([x,v])=>worldXZ(point(x,0,v)));
  const buildings=tile.buildings.flatMap(b=>{
    const name=names.get(b.id);if(!name)return [b];
    if(name==='C'||name==='formerTower')return [];
    const record={...b,id:'pier45:shed-'+name.toLowerCase(),baseY:deck,footprint:outlines[name]};
    if(name==='A')return [{...record,footprint:[outlines.A[0],...notch,...outlines.A.slice(1)]},
      {...record,id:'pier45:shed-a-portal',footprint:notch,underY:doorHead,baseY:doorHead}];
    if(name==='D')return [{...record,topY:12.1},{...record,id:'pier45:shed-d-lookout',
      footprint:dLookout.map(([s,v])=>worldXZ(dPoint(s,0,v))),baseY:11.55,topY:15.16,underY:11.55}];
    return [record];
  });
  return {...tile,buildings,pier45ShedSources:original};
}
