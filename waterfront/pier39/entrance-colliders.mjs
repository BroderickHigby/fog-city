// The city survey combines a pedestrian overpass, retail buildings and open
// colonnades into one roof footprint. Replace the retained retail solid after
// splitStreetSpans has separated the garage and the Embarcadero bridge.
import shapes from './entrance-footprints.json' with {type:'json'};
import {giftShopWalls} from './shop-entrance.mjs';
import {housesIn} from '../../src/sim/pack.ts';

export const SHOP = '201006.0000037';
export const AQUARIUM = '201006.0001095';
export const ENTRANCE_SOURCES = new Set([SHOP,AQUARIUM]);

const PORTAL_DIRECTION = [.713,.701];
export function portalPoint(s, y, outward=0) {
  const [dx,dz]=PORTAL_DIRECTION;
  return [-1437.76+s*dx-outward*dz,y,-1451.94+s*dz+outward*dx];
}

export const giftColumns=[];
for(const i of [0,1,3]){
  const [ax,az]=shapes.giftTerrace[i], [bx,bz]=shapes.giftTerrace[(i+1)%shapes.giftTerrace.length];
  const dx=bx-ax,dz=bz-az,len=Math.hypot(dx,dz),count=Math.round(len/4.75);
  for(let j=0;j<count;j++)giftColumns.push([ax+dx*j/count+.17*dz/len,az+dz*j/count-.17*dx/len]);
}

function columnPolygon(x,z){
  const cs=Math.cos(.17),sn=Math.sin(.17);
  return [[-.315,-.315],[-.315,.315],[.315,.315],[.315,-.315]]
    .map(([along,across])=>[x+along*sn+across*cs,z-along*cs+across*sn]);
}

function piecesFor(source) {
  const piece=(suffix,footprint,topY,underY)=>({
    ...source,id:source.id+':entrance:'+suffix,footprint,topY,...(underY===undefined?{}:{underY})
  });
  if(source.id===AQUARIUM) {
    return [piece('gallery',shapes.aquarium,7.15),piece('upper-hall',shapes.aquariumUpper,14.75)];
  }
  const portal=[[-3.35,-3.18],[3.35,-3.18],[3.35,.07],[-3.35,.07]].map(([s,d])=>{
    const [x,,z]=portalPoint(s,0,d);return [x,z];
  });
  return [
    ...shapes.sheds.map((ring,i)=>piece('retail-'+i,ring,10.38)),
    piece('foyer',shapes.foyer,8.07),piece('guitar-door',portal,9.36),
    piece('octagon',shapes.pavilion,15.82),
    piece('upper-walk',shapes.connector,9.08,7.31),
    ...giftShopWalls().map((ring,i)=>piece('recessed-gift-shop-'+i,ring,7.39)),
    piece('gift-terrace',shapes.giftTerrace,7.39,6.96),
    ...giftColumns.map(([x,z],i)=>piece('terrace-column-'+i,columnPolygon(x,z),6.98))
  ];
}

export function replacePier39EntranceTile(tile) {
  const sources=housesIn(tile,ENTRANCE_SOURCES);
  if(!sources.length)return tile;
  // Keep the original IDs and full survey outlines for city near- and far-LOD
  // mesh suppression. Only the simulation uses the distinct collision records.
  const buildings=tile.buildings.flatMap(b=>sources.includes(b)?piecesFor(b):[b]);
  return {...tile,buildings,pier39EntranceSources:sources};
}
