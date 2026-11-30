import { nearbyBuildings } from '../../src/sim/world.ts';
import { replaceFootBuilding } from '../foot-building.mjs';
import { wing,wingPoint } from './pier-wing-site.mjs';

const xy=(u,out)=>{const [x,,z]=wingPoint(u,0,out);return [x,z];};

export function pierWingFootWorld(world) {
  const tile=world.tiles.find(t=>t.tileId===wing.tile);
  const source=tile?.buildings.find(b=>b.id===wing.building);
  const active=source && nearbyBuildings(world,...wing.north,.3).find(b=>b.id===wing.building);
  const a=active?.footprint[wing.edge],b=active?.footprint[wing.edge+1];
  if (!a || !b || Math.hypot(a[0]-wing.north[0],a[1]-wing.north[1])>.03 ||
    Math.hypot(b[0]-wing.south[0],b[1]-wing.south[1])>.03) return world;
  const ring=active.footprint.slice(), cuts=[], extras=[];
  // A standing walker meets each closed leaf near its moulding. The original
  // lot still blocks cars. The promenade is clear beyond the southern corner.
  const depth=wing.leafDepth-.074;
  for(const [l,r] of wing.doors){
    const L=l+.015,R=r-.015;
    cuts.push(xy(L,0),xy(L,-depth),xy(R,-depth),xy(R,0));
    extras.push({...active,id:wing.building+'-wing-lintel-'+l,underY:wing.doorHead,
      footprint:[xy(L,0),xy(R,0),xy(R,-depth),xy(L,-depth)]});
  }
  for(const [i,u] of wing.pots.entries()){
    const h=wing.potHalf+.032,d=wing.potOut;
    extras.push({...active,id:wing.building+'-wing-planter-'+u,topY:wing.potGrades[i]+wing.potHeight,
      footprint:[xy(u-h,d-h),xy(u+h,d-h),xy(u+h,d+h),xy(u-h,d+h)]});
  }
  ring.splice(wing.edge+1,0,...cuts);
  return replaceFootBuilding(world,active,[{...active,footprint:ring},...extras]);
}
