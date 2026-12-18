import {nearbyBuildings} from '../../src/sim/world.ts';
import {replaceFootBuilding} from '../foot-building.mjs';
import {DAVIS_EAST, DAVIS_SERVICE} from './davis-east-tile.mjs';

// A car sees the municipal footprint. The walker may enter the recesses up to
// their actual glazing, steel access panels or frames, under the masonry lintels.
export function davisEastFootWorld(world) {
  const tile = world.tiles.find(t => t.tileId === DAVIS_EAST.tile);
  const original = tile?.buildings.find(b => b.id === DAVIS_EAST.id);
  const active = original && nearbyBuildings(world,...DAVIS_EAST.south,.35).find(b => b.id === DAVIS_EAST.id);
  if (!active) return world;
  const ring = active.footprint.slice(), heads = [];
  function recesses(edge, site, bays) {
    const a = original.footprint[edge], b = original.footprint[(edge+1)%original.footprint.length];
    const i = ring.indexOf(a);
    if (!a || !b || i < 0 || ring[(i+1)%ring.length] !== b ||
      Math.hypot(a[0]-site.south[0],a[1]-site.south[1])>.035 ||
      Math.hypot(b[0]-site.north[0],b[1]-site.north[1])>.035) return;
    const length = Math.hypot(a[0]-b[0],a[1]-b[1]), ux = (a[0]-b[0])/length, uz = (a[1]-b[1])/length;
    const point = (u,d) => [b[0]+u*ux-d*uz,b[1]+u*uz+d*ux];
    const inset = [];
    for (const {l,r,depth,frameDepth,at,half,head,relief = []} of [...bays].reverse()) {
      inset.push(point(r,0),point(r,depth));
      for (const [left,right,nose] of [...relief].reverse()) {
        inset.push(point(right,depth),point(right,nose),point(left,nose),point(left,depth));
      }
      if (at !== undefined) inset.push(point(at+half,depth),point(at+half,frameDepth),point(at-half,frameDepth),point(at-half,depth));
      inset.push(point(l,depth),point(l,0));
      heads.push({...active,id:site===DAVIS_EAST ? site.id+'-east-head-'+l : DAVIS_EAST.id+'-service-head-'+l,
        underY:site.grade+head,footprint:[point(l,0),point(r,0),point(r,depth),point(l,depth)]});
    }
    ring.splice(i+1,0,...inset);
  }
  recesses(42,DAVIS_EAST,DAVIS_EAST.groundLights.map(([l,r]) => ({l,r,depth:DAVIS_EAST.glassDepth,
    frameDepth:DAVIS_EAST.frameDepth,at:l+(r-l)*.47,half:.023,head:DAVIS_EAST.groundHead})));
  const site = DAVIS_SERVICE, [l,r] = site.glazing;
  // A standing walker meets the handle or a blade/divider nose before the
  // deeper steel below it. Trace that silhouette across the equipment bay.
  const ventL=site.doorEnd+.020, ventR=site.equipment[1]-.040;
  const bank=(ventR-ventL)/3, equipmentRelief=[
    [site.equipment[0]+.27,site.equipment[0]+.30,site.equipmentDepth-.028],
    [site.equipment[0]+.30,site.equipment[0]+.43,site.equipmentDepth-.054],
    [site.doorEnd-.058,site.doorEnd-.026,site.equipmentDepth-.017],
  ];
  for (let i=0; i<3; i++) {
    const start=ventL+i*bank;
    equipmentRelief.push([start,start+.031,site.dividerNose],[start+.031,start+bank,site.bladeNose]);
  }
  recesses(site.edge,site,[
    {l:site.equipment[0],r:site.equipment[1],depth:site.equipmentDepth,head:site.equipmentHead,relief:equipmentRelief},
    {l,r,depth:site.glassDepth,at:l+(r-l)*.46,half:.021,frameDepth:site.glassDepth-.061,head:site.glassHead},
  ]);
  if (!heads.length) return world;
  return replaceFootBuilding(world,active,[{...active,footprint:ring},...heads]);
}
