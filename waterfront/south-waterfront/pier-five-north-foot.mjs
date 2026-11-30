import { meshGroundHeight, nearbyBuildings } from '../../src/sim/world.ts';
import { replaceFootBuilding } from '../foot-building.mjs';
import { CENTRAL_BULKHEADS } from './sites.mjs';
import { PIER_FIVE_NORTH as bay } from './pier-five-north.js';
import { PIER_FIVE_OUTER_NORTH as outer } from './pier-five-outer-north.js';

// The north wing and the two south thresholds share one cadastral building.
// Work from its active walking shell, retaining any earlier replacements.
export function pierFiveNorthFootWorld(world) {
  const tile=world.tiles.find(t=>t.tileId==='t-1_-1');
  const survey=tile?.buildings.find(b=>b.id===CENTRAL_BULKHEADS[1])?.footprint;
  if(!survey?.[10])return world;
  const origin=survey[2], next=survey[3], end=survey[10];
  const active=nearbyBuildings(world,...origin,.5).find(b=>b.id===CENTRAL_BULKHEADS[1]);
  if(!active)return world;
  const ring=active.footprint,i=ring.indexOf(origin);
  if(i<0 || ring[i+1]!==next)return world;
  const length=Math.hypot(end[0]-origin[0],end[1]-origin[1]);
  const ux=(end[0]-origin[0])/length,uz=(end[1]-origin[1])/length;
  const point=(s,d)=>[origin[0]+ux*s-uz*d,origin[1]+uz*s+ux*d];
  const x=next[0]-origin[0],z=next[1]-origin[1];
  const slope=(-x*uz+z*ux)/(x*ux+z*uz);
  const [wl,wr]=bay.window,[dl,dr]=bay.door,lip=.035;
  function sillEdge(l,r,nose){
    return [[l-lip,(l-lip)*slope],[l-lip,nose],[r+lip,nose],[r+lip,(r+lip)*slope]];
  }
  const outline=[...outer.lower.flatMap(([l,r])=>sillEdge(l,r,outer.sillNose)),
    ...sillEdge(wl,wr,bay.sillNose),
    [dl-lip,(dl-lip)*slope],[dl-lip,bay.jamb],[dl,bay.jamb],
    [dl,bay.doorFace],[bay.lever[0],bay.doorFace],[bay.lever[0],bay.leverFace],
    [bay.lever[1],bay.leverFace],[bay.lever[1],bay.doorFace],[dr,bay.doorFace],[dr,bay.jamb],
    [dr+lip,bay.jamb],[dr+lip,(dr+lip)*slope]];
  const shell={...active,footprint:[...ring.slice(0,i+1),...outline.map(([s,d])=>point(s,d)),...ring.slice(i+1)]};
  const datum=meshGroundHeight(world,...point(length/2,0))-.06;
  const lintel={...active,id:active.id+'-north-personnel-head',underY:datum+bay.head,
    footprint:[point(dl,bay.jamb),point(dl,bay.doorFace),point(dr,bay.doorFace),point(dr,bay.jamb)]};
  return replaceFootBuilding(world,active,[shell,lintel]);
}
