import { nearbyBuildings } from '../../src/sim/world.ts';
import { replaceFootBuilding } from '../foot-building.mjs';
import { entry,sitePoint,wing } from './pier-wing-site.mjs';

const xy=(u,out)=>{const [x,,z]=sitePoint(entry,u,0,out);return [x,z];};
const rect=(left,right,front,back)=>[xy(left,front),xy(right,front),xy(right,back),xy(left,back)];

export function pierEntryFootWorld(world){
  const original=world.tiles.find(t=>t.tileId===wing.tile)?.buildings.find(b=>b.id===wing.building);
  const active=original && nearbyBuildings(world,...entry.north,.30).find(b=>b.id===wing.building);
  const a=active?.footprint[entry.edge], b=active?.footprint[entry.edge+1];
  if(!a || !b || Math.hypot(a[0]-entry.north[0],a[1]-entry.north[1])>.034 ||
    Math.hypot(b[0]-entry.south[0],b[1]-entry.south[1])>.034)return world;
  const extras=[],pieces=[], cuts=[];
  for(const [l,r] of [[0,1.56],[10.18,12.30],[20.75,entry.length]])
    pieces.push({l,r,out:.103});
  for(const [i,[l,r]] of [...entry.doors,...entry.portals].entries()){
    const depth=i<2?wing.leafDepth-.074:i===2?entry.portDepth-.025:entry.portDepth;
    const margin=i<2?.015:.076;
    pieces.push({l:l+margin,r:r-margin,out:-depth});
    extras.push({...active,id:wing.building+'-entry-head-'+i,underY:i<2?wing.doorHead:7.54,
      footprint:rect(l+margin,r-margin,-depth,0)});
  }
  for(const {l,r,out} of pieces.sort((v,w)=>v.l-w.l)){
    if(l>.001)cuts.push(xy(l,0));
    cuts.push(xy(l,out),xy(r,out));
    if(r<entry.length-.001)cuts.push(xy(r,0));
  }
  const ring=active.footprint.slice();ring.splice(entry.edge+1,0,...cuts);
  for(const [i,u] of entry.pots.entries()){
    const h=entry.potHalf+.032,d=entry.potOut;
    extras.push({...active,id:wing.building+'-entrance-pot-'+i,topY:entry.potGrades[i]+entry.potHeight,
      footprint:rect(u-h,u+h,d+h,d-h)});
  }
  const [l,r]=entry.landing;
  // Both shallow levels are reachable from the promenade and form the actual support
  // under the two closed entries. Their inner ends extend into the shallow reveals.
  extras.push({...active,id:wing.building+'-entry-first-step',topY:entry.landingY-.14,footprint:rect(l,r,entry.stepOut,-.02)},
    {...active,id:wing.building+'-entry-landing',topY:entry.landingY,footprint:rect(l+.08,r-.08,entry.landingOut,-entry.portDepth)},
    {...active,id:wing.building+'-entry-menu',underY:4.165,topY:5.045,footprint:rect(19.77,20.43,.118,0)});
  return replaceFootBuilding(world,active,[{...active,footprint:ring},...extras]);
}
