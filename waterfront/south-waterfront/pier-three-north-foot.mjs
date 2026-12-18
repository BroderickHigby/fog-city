import { nearbyBuildings } from '../../src/sim/world.ts';
import { replaceFootBuilding } from '../foot-building.mjs';
import { passagePoint, passageLocal, PIER_HALF_PASSAGE } from './pier-half-passage-profile.mjs';
import { NORTH_WING } from './pier-three-north.js';

// The cadastral shell puts the walker behind the toes of the measured
// Embarcadero windows. Move only this part of its front edge to the solid
// sill caps and the hardware on the recessed, closed double door.
export function pierThreeNorthFootWorld(world) {
  const [left,right]=NORTH_WING.limits, [doorL,doorR]=NORTH_WING.door;
  const mid=(doorL+doorR)/2;
  const [x,z]=passagePoint((left+right)/2,2);
  const source=nearbyBuildings(world,x,z,.5).find(b=>b.id===PIER_HALF_PASSAGE.hall+'-north-wall');
  if(!source)return world;
  const ring=source.footprint;
  const i=ring.findIndex((p,j)=>{
    const [a,ad]=passageLocal(...p),[b,bd]=passageLocal(...ring[(j+1)%ring.length]);
    return a<left && b>=right-.012 && Math.abs(ad)<.025 && Math.abs(bd)<.025;
  });
  if(i<0)return world;
  const [a,ad]=passageLocal(...ring[i]),[b,bd]=passageLocal(...ring[(i+1)%ring.length]);
  const edge=s=>ad+(bd-ad)*(s-a)/(b-a);
  const runEnd=Math.min(right,b);
  const outline=[[left,edge(left)]];
  let start=left;
  function span(end,depth) {
    outline.push([start,depth],[end,depth]);
    start=end;
  }
  span(doorL-.115,-.77);span(doorL,-.693);
  span(doorL+.071,-.225);span(mid-.142,-.214);
  span(mid-.108,-.353);span(mid-.058,-.214);
  span(mid+.058,-.270);span(mid+.108,-.214);
  span(mid+.142,-.353);span(doorR-.071,-.214);
  span(doorR,-.225);span(doorR+.115,-.693);
  span(runEnd,-.77);
  if(runEnd<b-.00001)outline.push([runEnd,edge(runEnd)]);
  const footprint=[...ring.slice(0,i+1),...outline.map(([s,d])=>passagePoint(s,d)),...ring.slice(i+1)];
  return replaceFootBuilding(world,source,[{...source,footprint}]);
}
