import { BufferAttribute, Vector3 } from 'three';
import { clipOfficePolygon } from '../embarcadero/harbor-office-site.mjs';
import { PIER_HALF_PASSAGE as bay, passageLocal } from './pier-half-passage-profile.mjs';

// The old connector has two walls across the passage. Its apron side folds
// at a surveyed corner. Keep the rest of each triangle, including its UVs.
const edges = [
  [[-163.72,-220.35],[-137.71,-184.89]],
  [[-144.44,-212.26],[-152.58,-212.65]],
  [[-152.58,-212.65],[-159.92,-223.01]],
];
const near = (p,[x,z]) => Math.hypot(p.x-x,p.z-z) < .045;
const station = v => passageLocal(v.p.x,v.p.z)[0];
const interpolate = (a,b,t) => ({
  p:a.p.clone().lerp(b.p,t), w:a.w.map((n,i)=>n+(b.w[i]-n)*t),
});
const clip = (poly,side) => clipOfficePolygon(poly,side,interpolate);

export function cutPierHalfConnector(id,geom,matrix) {
  if (id !== bay.tile) return false;
  const range = geom.userData.fcBuildings?.find(([key])=>key===bay.connector);
  const index=geom.getIndex(), pos=geom.getAttribute('position'), facade=geom.getAttribute('_facade');
  if(!range || !index || !pos || !facade) return false;
  const [,start,size]=range, cuts=new Map(), found=edges.map(()=>0);
  for(let at=start;at<start+size;at+=3) {
    const ids=[index.getX(at),index.getX(at+1),index.getX(at+2)];
    if(ids.some(i=>facade.getW(i)>=.5)) continue;
    const tri=ids.map((i,k)=>({p:new Vector3().fromBufferAttribute(pos,i).applyMatrix4(matrix),
      w:[+(k===0),+(k===1),+(k===2)]}));
    const e=edges.findIndex(([a,b])=>tri.every(v=>near(v.p,a)||near(v.p,b)) &&
      tri.some(v=>near(v.p,a)) && tri.some(v=>near(v.p,b)));
    if(e<0) continue;
    cuts.set(at,{tri,ids});found[e]++;
  }
  if(!found.every(n=>n===2)) return false;
  const vertices=[], rebuilt=[];
  for(let at=start;at<start+size;at+=3) {
    const cut=cuts.get(at);
    if(!cut) { rebuilt.push(index.getX(at),index.getX(at+1),index.getX(at+2)); continue; }
    const {tri,ids}=cut;
    const strip=clip(clip(tri,v=>station(v)-bay.left),v=>bay.right-station(v));
    const kept=[clip(tri,v=>bay.left-station(v)),clip(tri,v=>station(v)-bay.right),clip(strip,v=>v.p.y-bay.ceilingY)];
    for(const polygon of kept) {
      if(polygon.length < 3) continue;
      const first=pos.count+vertices.length;
      for(const v of polygon) vertices.push({ids,weights:v.w});
      for(let i=2;i<polygon.length;i++)rebuilt.push(first,first+i-1,first+i);
    }
  }
  for(const [key,attr] of Object.entries(geom.attributes)) {
    const Size=attr.array.constructor, width=attr.itemSize;
    const out=new BufferAttribute(new Size((pos.count+vertices.length)*width),width,attr.normalized);
    for(let i=0;i<pos.count;i++)for(let k=0;k<width;k++)out.setComponent(i,k,attr.getComponent(i,k));
    vertices.forEach(({ids,weights},j)=>{
      for(let k=0;k<width;k++)out.setComponent(pos.count+j,k,ids.reduce((v,i,n)=>v+attr.getComponent(i,k)*weights[n],0));
    });
    geom.setAttribute(key,out);
  }
  const end=start+size, delta=rebuilt.length-size;
  geom.setIndex([...index.array.slice(0,start),...rebuilt,...index.array.slice(end)]);
  geom.userData.fcBuildings=geom.userData.fcBuildings.map(([key,at,count])=>
    [key,at>=end?at+delta:at,key===bay.connector?count+delta:count]);
  return true;
}
