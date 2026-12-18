import { meshGroundHeight, nearbyBuildings } from '../../src/sim/world.ts';
import { replaceFootBuilding } from '../foot-building.mjs';
import { CENTRAL_BULKHEADS } from './sites.mjs';
import { PIER_FIVE_STAFF as staff } from './pier-five-staff.js';

// The 2021 south loading door is shut. Its steel meeting rail is 0.479 m
// behind the street plane. Cars keep the original surveyed footprint.
export function pierFiveLoadingFootWorld(world) {
  const tile=world.tiles.find(tile=>tile.tileId==='t-1_-1');
  const source=tile?.buildings.find(building=>building.id===CENTRAL_BULKHEADS[1]);
  if(!source)return world;
  const ring=source.footprint, origin=ring[2], end=ring[10], edge=ring[9];
  if(!end||!nearbyBuildings(world,...edge,.5).includes(source))return world;
  const length=Math.hypot(end[0]-origin[0],end[1]-origin[1]);
  const ux=(end[0]-origin[0])/length,uz=(end[1]-origin[1])/length;
  const point=(s,d)=>[origin[0]+ux*s-uz*d,origin[1]+uz*s+ux*d];
  const station=(edge[0]-origin[0])*ux+(edge[1]-origin[1])*uz;
  const offset=-(edge[0]-origin[0])*uz+(edge[1]-origin[1])*ux;
  const surveyDepth=s=>offset*(length-s)/(length-station);

  // Pier 5's southern wing occupies the final 32.5% of this survey axis.
  // Its neighboring staff bay and loading bay split that span 0.66 to 1.
  const bayWidth=length*.325/1.66;
  const center=length-bayWidth+bayWidth*.515,half=bayWidth*.291;
  const left=center-half,right=center+half,rail=-.479;
  const [wl,wr]=staff.window,[dl,dr]=staff.door,mid=(dl+dr)/2;
  const staffOutline=[point(wl-.065,surveyDepth(wl-.065)),point(wl-.065,staff.windowNose),
    point(wr+.065,staff.windowNose),point(wr+.065,surveyDepth(wr+.065)),
    point(dl-.065,surveyDepth(dl-.065)),point(dl-.065,.069),point(dl,.069)];
  // The walking capsule spans the midrail of each closed leaf, plus the
  // forward face of either handle if it falls within the capsule radius.
  let previous=dl;
  function staffSpan(end,depth) {
    staffOutline.push(point(previous,depth),point(end,depth));
    previous=end;
  }
  staffSpan(dl+.047,staff.doorFace+.023);
  staffSpan(mid-.146,staff.doorFace);
  staffSpan(mid-.110,staff.handleDepth);
  staffSpan(mid+.110,staff.doorFace+.007);
  staffSpan(mid+.146,staff.handleDepth);
  staffSpan(dr-.047,staff.doorFace);
  staffSpan(dr,staff.doorFace+.023);
  staffOutline.push(point(dr,.069),point(dr+.065,.069),point(dr+.065,surveyDepth(dr+.065)));
  const outline=[...staffOutline,point(left,surveyDepth(left)),point(left,rail),
    point(right,rail),point(right,surveyDepth(right))];
  const shell={...source,footprint:[...ring.slice(0,10),...outline,...ring.slice(10)]};

  // Retain the overhead stone and the real curved soffit for jumping players.
  // The arch is tessellated in ten strips in the renderer. Each matching
  // pedestrian band starts at the lower end of that strip's soffit.
  const ground=meshGroundHeight(world,...point(length/2,0))-.06;
  const riseAt=t=>4.64+.52*(1-t*t);
  const lintels=[{...source,id:source.id+'-staff-head',underY:ground+staff.head,
    footprint:[point(dl,.069),point(dl,staff.doorFace),point(dr,staff.doorFace),point(dr,.069)]}];
  for(let i=0;i<10;i++){
    const t0=i/5-1,t1=(i+1)/5-1,a=center+half*t0,b=center+half*t1;
    lintels.push({...source,id:source.id+'-loading-head-'+i,
      underY:ground+Math.min(riseAt(t0),riseAt(t1)),
      footprint:[point(a,surveyDepth(a)),point(a,rail),point(b,rail),point(b,surveyDepth(b))]});
  }
  return replaceFootBuilding(world,source,[shell,...lintels]);
}
