import { BufferAttribute, Vector3 } from 'three';
import { HARBOR_OFFICE as office, clipOfficePolygon, officeDepth, officeRoofBands, officeSkinHeight } from './harbor-office-site.mjs';

const atDepth = v => officeDepth(v.p.x, v.p.z);
const interpolate = (a,b,t) => ({p:a.p.clone().lerp(b.p,t), w:a.w.map((n,i)=>n+(b.w[i]-n)*t)});
const clip = (poly,distance) => clipOfficePolygon(poly,distance,interpolate);

export function fitHarborOffice(id,geo,matrix) {
  if (id !== office.tile) return false;
  const range = geo.userData.fcBuildings?.find(([parcel])=>parcel===office.id);
  const pos=geo.getAttribute('position'), facade=geo.getAttribute('_facade'), index=geo.getIndex();
  if (!range || !pos || !facade || !index) return false;
  const [,first,count]=range, inverse=matrix.clone().invert(), tris=[];
  for (let at=first;at<first+count;at+=3) {
    const ids=[index.getX(at),index.getX(at+1),index.getX(at+2)];
    const tri=ids.map((i,k)=>({p:new Vector3().fromBufferAttribute(pos,i).applyMatrix4(matrix),
      w:[+(k===0),+(k===1),+(k===2)]}));
    const ys=tri.map(v=>v.p.y), roof=facade.getW(ids[0])>=.5;
    const upperStreet=!roof && Math.abs(Math.min(...ys)-office.lintel)<.04 &&
      Math.abs(Math.max(...ys)-office.surveyedTop)<.04 && tri.every(({p})=>
        [office.south,office.north].some(([x,z])=>Math.hypot(p.x-x,p.z-z)<.04));
    tris.push({at,ids,tri,roof,upperStreet});
  }
  // Fail closed if the actual compressed or fallback tile no longer has the
  // exact two street triangles left by the restaurant's ground-floor adapter.
  if (tris.filter(tri=>tri.upperStreet).length !== 2) return false;

  const newVertices=[], newIndices=[];
  function append(poly,ids) {
    if (poly.length<3) return;
    const start=pos.count+newVertices.length;
    for(const v of poly) newVertices.push({point:v.p.clone().applyMatrix4(inverse), weights:v.w, ids});
    for(let j=1;j+1<poly.length;j++) newIndices.push(start,start+j,start+j+1);
  }
  for (const {at,ids,tri,roof,upperStreet} of tris) {
    // The fallback builder puts an arbitrary penthouse atop the surveyed box.
    // The dated orthophoto instead shows localized equipment on the membrane.
    const penthouse=tri.some(v=>v.p.y>office.surveyedTop+.05);
    if (!upperStreet && !penthouse) for (const band of officeRoofBands) {
      const [lo,hi]=band;
      let poly=tri;
      const start=roof ? Math.max(lo,office.nativeRoofStart) : lo;
      if (Number.isFinite(start)) poly=clip(poly,v=>atDepth(v)-start);
      if (Number.isFinite(hi)) poly=clip(poly,v=>hi-atDepth(v));
      if (roof) poly=poly.map(v=>({...v,p:new Vector3(v.p.x,office.membrane,v.p.z)}));
      else poly=clip(poly,v=>officeSkinHeight(atDepth(v),band)-v.p.y);
      append(poly,ids);
    }
    index.setX(at+1,ids[0]);index.setX(at+2,ids[0]);
  }
  for(const [name,old] of Object.entries(geo.attributes)) {
    const Type=name==='position' ? Float32Array : old.array.constructor;
    const updated=new BufferAttribute(new Type((pos.count+newVertices.length)*old.itemSize),old.itemSize,old.normalized);
    for(let i=0;i<old.count;i++) for(let c=0;c<old.itemSize;c++)
      updated.setComponent(i,c,old.getComponent(i,c));
    newVertices.forEach(({point,weights,ids},j)=>{
      const i=pos.count+j;
      if(name==='position') updated.setXYZ(i,point.x,point.y,point.z);
      else for(let c=0;c<old.itemSize;c++)
        updated.setComponent(i,c,weights.reduce((sum,w,k)=>sum+w*old.getComponent(ids[k],c),0));
    });
    geo.setAttribute(name,updated);
  }
  const end=first+count;
  geo.setIndex([...index.array.slice(0,end),...newIndices,...index.array.slice(end)]);
  geo.userData.fcBuildings=geo.userData.fcBuildings.map(([key,start,size])=>[key,
    start>=end ? start+newIndices.length : start, key===office.id ? size+newIndices.length : size]);
  return true;
}
export function createHarborOfficeTile(createFront) {
  const ready=new WeakSet();
  let active,night=0;
  return {
    prepare(id,geometry,matrix,group,records) {
      if (!fitHarborOffice(id,geometry,matrix)) return;
      ready.add(group);
      const parcel=records.get(office.id);
      // A generated flat-roof unit at the former survey maximum would float.
      if (parcel) records.set(office.id,{...parcel,topY:office.membrane,footprint:[]});
    },
    mount(group) {
      if(!ready.delete(group)) return;
      active=createFront();group.add(active);active.userData.setNight(night);
    },
    setNight(value) { night=value;active?.userData.setNight(value); },
    unload(group) {
      if(active?.parent!==group) return;
      active.removeFromParent();active.userData.dispose();active=undefined;
    },
  };
}
