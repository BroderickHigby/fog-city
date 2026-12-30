// DataSF LiDAR footprint and the 2025 city orthophoto locate Pier 43 at the
// water end of its rail apron. Across points northeast and out points inshore.
import {housesIn} from '../../src/sim/pack.ts';

export const ARCH_SOURCE = '201006.0030019';
const archSources = new Set([ARCH_SOURCE]);
export const apronY = 1.55;
export const archHalfWidth = 10.32;
export const boreRadius = 4.92;
export const springY = 5.38;
export const archDepth = 7.9;
const axisLength = Math.hypot(9.35,18.42);
const ux = 9.35 / axisLength, uz = -18.42 / axisLength;
export function archPoint(u,y,d) {
  return [-1730.23 + ux*u - uz*d, y, -1527.52 + uz*u + ux*d];
}
export function archRectangle(left,right,back,front) {
  return [[left,back],[right,back],[right,front],[left,front]].map(([u,d])=>{
    const [x,,z]=archPoint(u,0,d);return [x,z];
  });
}

export function replaceFerryArchTile(tile) {
  const [source]=housesIn(tile,archSources);
  if(!source)return tile;
  const piece=(name,left,right,back,front,topY,underY)=>({
    ...source,id:ARCH_SOURCE+':'+name,footprint:archRectangle(left,right,back,front),topY,
    ...(underY===undefined?{}:{underY})
  });
  const half=archDepth/2;
  const structures=[
    piece('west-pier',-archHalfWidth,-boreRadius,-half,half,14.77),
    piece('east-pier',boreRadius,archHalfWidth,-half,half,14.77),
    piece('hoist-house',-13.35,-archHalfWidth,-3.25,2.95,6.68),
    piece('pediment',-boreRadius,boreRadius,-half,half,17.07,springY+boreRadius),
    piece('apron-barrier',-6.05,6.05,28.4,28.56,apronY+1.02)
  ];
  return {...tile,pier43Source:source,buildings:tile.buildings.flatMap(b=>b===source?structures:[b])};
}
