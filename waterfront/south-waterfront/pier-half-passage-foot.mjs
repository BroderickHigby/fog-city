import { PIER_ONE } from './sites.mjs';
import { meshGroundHeight } from '../../src/sim/world.ts';
import { replaceFootBuilding } from '../foot-building.mjs';
import { clipOfficePolygon } from '../embarcadero/harbor-office-site.mjs';
import { PIER_HALF_PASSAGE as bay, PIER_HALF_GUARD, PIER_HALF_GUARD_HEIGHT,
  PIER_HALF_GUARD_RADIUS, passageDockStart, passageFloorY, passageLocal, passagePoint } from './pier-half-passage-profile.mjs';

const station = ([x,z]) => passageLocal(x,z)[0];
const mix = (a,b,t) => [a[0]+t*(b[0]-a[0]), a[1]+t*(b[1]-a[1])];
function partsFor(source) {
  const cut = (ring, edge, side) => clipOfficePolygon(ring,p => side*(station(p)-edge),mix);
  const ring = source.footprint;
  const north = cut(ring,bay.left,-1);
  const south = cut(ring,bay.right,1);
  const overhead = cut(cut(ring,bay.left,1),bay.right,-1);
  return [
    {...source, id:source.id+'-north-wall', footprint:north},
    {...source, id:source.id+'-south-wall', footprint:south},
    {...source, id:source.id+'-passage-ceiling', footprint:overhead, underY:bay.ceilingY},
  ];
}

function quayRails() {
  return PIER_HALF_GUARD.slice(1).map(([s1,d1],i)=>{
    const [s0,d0]=PIER_HALF_GUARD[i], length=Math.hypot(s1-s0,d1-d0);
    const ds=(d1-d0)/length*PIER_HALF_GUARD_RADIUS, dd=(s0-s1)/length*PIER_HALF_GUARD_RADIUS;
    return {id:'pier-half-quay-rail-'+i,baseY:PIER_ONE.deckY,topY:PIER_ONE.deckY+PIER_HALF_GUARD_HEIGHT,
      underY:PIER_ONE.deckY,footprint:[
        passagePoint(s0+ds,d0+dd),passagePoint(s1+ds,d1+dd),
        passagePoint(s1-ds,d1-dd),passagePoint(s0-ds,d0-dd)
      ]};
  });
}

// The rasterized shoreline cuts across the concrete pier. Open the measured
// 2.5 m lane between its real water-side railing and dockside return. Other
// walls, both ends of this segment, and the cab's original shore stay solid.
function openPierLane(walls) {
  if (!walls) return walls;
  const i=walls.segments.findIndex(w=>w.kind==='shore' && w.ax===-135 && w.az===-210 && w.bx===-155 && w.bz===-220);
  if (i<0) return walls;
  const w=walls.segments[i], a=passageLocal(w.ax,w.az)[0], b=passageLocal(w.bx,w.bz)[0];
  const before=(91-a)/(b-a), after=(88.52-a)/(b-a);
  const slice=(t,u)=>({...w,ax:w.ax+t*(w.bx-w.ax),az:w.az+t*(w.bz-w.az),
    bx:w.ax+u*(w.bx-w.ax),bz:w.az+u*(w.bz-w.az),len:(u-t)*w.len,
    reachA:t===0?w.reachA:0,reachB:u===1?w.reachB:0});
  const segments=walls.segments.slice(), j=segments.length;
  segments[i]=slice(0,before);
  segments.push(slice(after,1));
  const cells=new Map(walls.cells);
  for(const [cell,ids] of walls.cells) if(ids.includes(i)) cells.set(cell,[...ids,j]);
  return {...walls,segments,cells};
}

// Split these two measured shells for the pedestrian index. Cars keep the
// original world, and other tenants on either side retain their solid walls.
export function pierHalfPassageFootWorld(world) {
  const tile = world.tiles.find(t => t.tileId === bay.tile);
  const buildings = [bay.hall,bay.connector].map(id => tile?.buildings.find(b => b.id===id));
  if (buildings.some(b => !b)) return world;
  let walking = world;
  for (const b of buildings) {
    const parts=partsFor(b);
    if (b.id===bay.connector) parts.push(...quayRails());
    walking=replaceFootBuilding(walking,b,parts);
  }
  const grade=(x,z)=>meshGroundHeight(world,x,z);
  return {...walking,walls:openPierLane(walking.walls),walkableGround(x,z) {
    if (x > -172 && x < -145 && z > -218 && z < -195) {
      const [s,d] = passageLocal(x,z);
      if (s>=bay.left && s<=bay.right && d>=0 && d<=passageDockStart(s))
        return passageFloorY(s,d,grade);
    }
    return world.walkableGround?.(x,z);
  }};
}
