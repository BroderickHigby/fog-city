// Four street corners from DataSF 3-D roofprints, in NW, SW, SE, NE order.
// The 2025 city ortho shows the hotel lightwell cutting the rectangular roof.
import {housesIn} from '../../src/sim/pack.ts';

export const WAREHOUSE='201006.0000329',TOWER=WAREHOUSE+'-tower';
export const HASLETT_SOURCES=new Set([WAREHOUSE,TOWER]);
export const corners=[[-2370.60,-1334.70],[-2358.01,-1252.08],[-2304.13,-1260.43],[-2317.43,-1343.17]];
export const width=Math.hypot(corners[3][0]-corners[0][0],corners[3][1]-corners[0][1]);
export const depth=Math.hypot(corners[1][0]-corners[0][0],corners[1][1]-corners[0][1]);
export const roofY=18.76,well={left:22.3,right:30.85,north:16.3,south:68.6,floorY:7.48};
export function location(x,z){
  const u=x/width,v=z/depth,m=[(1-u)*(1-v),(1-u)*v,u*v,u*(1-v)];
  return [0,1].map(k=>corners.reduce((sum,p,i)=>sum+m[i]*p[k],0));
}
export function rectangle(l,n,r,s){return [[l,n],[r,n],[r,s],[l,s]].map(([x,z])=>location(x,z));}
export function replaceHaslettTile(tile){
  const sources=housesIn(tile,HASLETT_SOURCES);
  if(!sources.length)return tile;
  const buildings=tile.buildings.flatMap(b=>{
    if(b.id===TOWER)return [];
    if(b.id!==WAREHOUSE)return [b];
    const piece=(label,footprint,topY)=>({...b,id:b.id+':haslett:'+label,footprint,topY});
    return [
      piece('north',rectangle(0,0,width,well.north),roofY),piece('south',rectangle(0,well.south,width,depth),roofY),
      piece('west',rectangle(0,well.north,well.left,well.south),roofY),piece('east',rectangle(well.right,well.north,width,well.south),roofY),
      piece('lightwell-floor',rectangle(well.left,well.north,well.right,well.south),well.floorY)
    ];
  });
  return {...tile,buildings,haslettSources:sources};
}

// The city storefront generator places 25 generic panels against this same
// hotel parcel. The NPS records and current street photo identify its entrances.
export const haslettShopIds=[
  'sf-1ba6bfd6a1f6','sf-2cdc1bc60ccc','sf-3051d82f2fec','sf-3b0e2480bdcb',
  'sf-4444627401b4','sf-44477cfec80d','sf-5aea49ceff12','sf-5cc19ed71db0',
  'sf-5cf7de4ae781','sf-77eb3751187f','sf-886bb0890b20','sf-97e6d06c817b',
  'sf-9ddf3f9afc4c','sf-aea8d2fc1aba','sf-b33ea328d93c','sf-b469e1fc3612',
  'sf-b5da1c01ad21','sf-b64a30cb1f9f','sf-bedefe75e26c','sf-c4296fb05364',
  'sf-c4ed5182c20d','sf-d622dd89f2d0','sf-d62cea8eb154','sf-e0613337a0f4',
  'sf-fa3befca57ac',
];

// Tree in C. Fenton’s NPS corner photograph, registered to the 2025 aerial crown on Jefferson.
export const visitorTree=[6610810,-2360.55,-1341.53,0,5.8];
