// Axes follow the long face of DataSF 201006.0002603. The inset below the
// upper floor is visible both from West Park and through to the ferry gates.
import outline from './terminal-outline.json' with {type:'json'};
import {housesIn} from '../../src/sim/pack.ts';
export {outline};
export const TERMINAL='201006.0002603',SERVICE='201006.0162005';
export const PIER41_SOURCES=new Set([TERMINAL,SERVICE]);
export const boothFloor=3.66, arcadeSoffit=6.91, terminalEave=10.52,roofDeck=13.22,serviceCap=7.03,towerCap=12.89;
export function terminalPoint(x,h,z){
  return [-1638.37+.825141135*x+.564926639*z,h,-1484.46-.564926639*x+.825141135*z];
}
export function ticketPoint(x,h,z){
  const [cx,cz]=outline.boothCenter;
  return [cx+.98857*x-.15074*z,h,cz+.15074*x+.98857*z];
}
export const ticketRing=[[-3.62,-1.99],[3.62,-1.99],[3.62,1.99],[-3.62,1.99]];
const worldRing=(ring,transform)=>ring.map(([x,z])=>{
  const [px,,pz]=transform(x,0,z);return [px,pz];
});
export function replacePier41BuildingTile(tile){
  const records=housesIn(tile,PIER41_SOURCES);
  const source=records.find(b=>b.id===TERMINAL);
  const kiosk=records.find(b=>b.id===SERVICE);
  if(!source&&!kiosk)return tile;
  const collider=(name,ring,roof,bottom)=>({
    ...source,id:'pier41:'+name,footprint:worldRing(ring,terminalPoint),topY:roof,
    ...(bottom===undefined?{}:{underY:bottom})
  });
  const replacement=source?[
    ...outline.shops.map((ring,i)=>collider('concourse-'+i,ring,arcadeSoffit)),
    collider('upper-storey',outline.upper,roofDeck,arcadeSoffit),
    collider('sign-tower',outline.tower,towerCap),
    collider('restaurant',outline.restaurant,8.32),
    {id:'pier41:west-marina-ticket-kiosk',footprint:worldRing(ticketRing,ticketPoint),baseY:boothFloor,topY:boothFloor+5.32}
  ]:[];
  const buildings=tile.buildings.flatMap(b=>{
    if(b===source)return replacement;
    if(b===kiosk)return [{...b,id:'pier41:service-kiosk',topY:serviceCap}];
    return [b];
  });
  return {...tile,buildings,...(source?{pier41TerminalSource:source}:{}),...(kiosk?{pier41ServiceSource:kiosk}:{})};
}
