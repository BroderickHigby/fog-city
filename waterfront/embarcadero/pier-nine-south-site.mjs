import {Vector3} from 'three';
import {nearbyBuildings} from '../../src/sim/world.ts';
import {replaceFootBuilding} from '../foot-building.mjs';
import {sitePoint} from './pier-wing-site.mjs';
import {maskEntryRelief,trackStockRelief} from './pier-entry-relief.mjs';

const north=[-369.36,-491.69], south=[-361.19,-479.96];
const length=Math.hypot(south[0]-north[0],south[1]-north[1]);
export const pierNineSouth=Object.freeze({
  tile:'t-1_-2',building:'201006.0000077',edge:17,north,south,length,roof:12.04,
  axis:[(south[0]-north[0])/length,(south[1]-north[1])/length],
  door:[1.42,3.24],windows:[[6.59,8.45],[9.68,11.63]],
  pilasters:[[0,.53],[3.84,5.48],[12.4,length]],
  grade:3.425,sill:4.53,head:8.63,doorDepth:.43,windowDepth:.235,
});
export const southPoint=(u,y,out=0)=>sitePoint(pierNineSouth,u,y,out);
const site=pierNineSouth;

// Native tiles can pack positions relative to a translated node. Identify all four
// corners in world space and accept exactly two wall triangles from this owner.
export function planPierNineFaceCut(site,tile,geometry,matrix){
  const {north,south}=site;
  if(tile!==site.tile)return null;
  const range=geometry.userData.fcBuildings?.find(([id])=>id===site.building);
  const index=geometry.getIndex(), pos=geometry.getAttribute('position'), surface=geometry.getAttribute('_facade');
  if(!range||!index||!pos||!surface)return null;
  const p=new Vector3(), corners=new Set(),slots=[];
  for(let i=range[1];i<range[1]+range[2];i+=3){
    const keys=new Set();
    for(let j=i;j<i+3;j++){
      const v=index.getX(j);
      if(surface.getW(v)>=.5)break;
      p.fromBufferAttribute(pos,v).applyMatrix4(matrix);
      const end=[north,south].findIndex(([x,z])=>Math.hypot(p.x-x,p.z-z)<.04);
      if(end<0)break;
      const bottom=p.y>=-.1&&p.y<=2.55;
      if(!bottom&&Math.abs(p.y-site.roof)>.04)break;
      keys.add(2*end+Number(!bottom));
    }
    if(keys.size===3){slots.push(i);for(const key of keys)corners.add(key);}
  }
  if(slots.length!==2||corners.size!==4)return null;
  return ()=>{
    for(const i of slots){index.setX(i+1,index.getX(i));index.setX(i+2,index.getX(i));}
    index.needsUpdate=true;
  };
}

export const planPierNineSouthCut=(tile,geometry,matrix)=>planPierNineFaceCut(site,tile,geometry,matrix);

// The stock roof moldings run along the parcel after the near-detail ranker.
// Suppress the two colored courses on this wall without reranking other faces.
export const mountPierNineRelief=tile=>trackStockRelief(tile,geometry=>
  maskEntryRelief(geometry,site,site,site.roof-.7));

// Another opening on this parcel may have inserted jambs earlier in the ring.
export function registeredFootEdge(building,site) {
  const close=(v,p)=>v&&Math.hypot(v[0]-p[0],v[1]-p[1])<.04;
  return building?.footprint.findIndex((v,i,ring)=>close(v,site.north)&&close(ring[i+1],site.south))??-1;
}

const xy=(u,out)=>{const [x,,z]=southPoint(u,0,out);return[x,z];};
export function pierNineSouthFootWorld(world){
  const tile=world.tiles.find(t=>t.tileId===site.tile);
  if(!tile?.buildings.some(b=>b.id===site.building))return world;
  const original=nearbyBuildings(world,...north,.35).find(b=>b.id===site.building);
  const edge=registeredFootEdge(original,site);
  if(edge<0)return world;
  const [l,r]=site.door, doorFront=site.doorDepth-.046;
  const ring=original.footprint.slice(), corners=[];
  const changes=[
    {left:l+.045,right:r-.045,out:-doorFront},
    ...site.pilasters.map(([left,right])=>({left,right,out:.073})),
  ].sort((a,b)=>a.left-b.left);
  for(const {left,right,out} of changes){
    if(left>.001)corners.push(xy(left,0));
    corners.push(xy(left,out),xy(right,out));
    if(right<length-.001)corners.push(xy(right,0));
  }
  ring.splice(edge+1,0,...corners);
  const head={...original,id:site.building+'-south-door-head',underY:site.grade+2.38,
    footprint:[xy(l+.045,0),xy(r-.045,0),xy(r-.045,-doorFront),xy(l+.045,-doorFront)]};
  // The glazed openings have a solid low wall. The projecting stone sill
  // at torso height is the first part a walking capsule can actually touch.
  const sills=site.windows.map(([a,b],i)=>({
    ...original,id:site.building+'-south-sill-'+i,underY:site.sill-.085,topY:site.sill,
    footprint:[xy(a-.04,.044),xy(b+.04,.044),xy(b+.04,0),xy(a-.04,0)],
  }));
  return replaceFootBuilding(world,original,[{...original,footprint:ring},head,...sills]);
}
