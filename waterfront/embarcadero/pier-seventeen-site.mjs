import {Vector3,BufferAttribute} from 'three';
import {meshGroundHeight,nearbyBuildings} from '../../src/sim/world.ts';
import {registeredFootEdge} from './pier-nine-south-site.mjs';
import {replaceFootBuilding} from '../foot-building.mjs';
import {maskEntryRelief,trackStockRelief} from './pier-entry-relief.mjs';
import {sitePoint} from './pier-wing-site.mjs';

const north=[-478.43,-668.70],south=[-467.71,-654.84],L=Math.hypot(south[0]-north[0],south[1]-north[1]);
export const pier17={tile:'t-1_-2',building:'201006.0000005',edge:4,north,south,length:L,
  axis:[(south[0]-north[0])/L,(south[1]-north[1])/L],roof:11.44,grade:3.76,
  darkStart:1.54,darkEnd:15.21,canopyEnd:19.12,run:12.04,
  lower:[2.91,8.13],upper:[2.72,13.85],door:[9.29,11.76],leaf:.59,
  lowerSill:4.91,lowerHead:7.10,upperSill:7.34,upperHead:8.58,doorHead:6.03};
const s=pier17,next=[-295.78,-775.24];
const vector=[next[0]-south[0],next[1]-south[1]];
export const drift=(vector[0]*s.axis[0]+vector[1]*s.axis[1])/(vector[0]*s.axis[1]-vector[1]*s.axis[0]);
export const pier17Point=(v,y,d)=>sitePoint(s,v+d*drift,y,-d);
export function pier17Local(x,z){
  const dx=x-north[0],dz=z-north[1],d=dx*s.axis[1]-dz*s.axis[0];
  return [dx*s.axis[0]+dz*s.axis[1]-d*drift,d];
}
const xy=(v,d)=>{const [x,,z]=pier17Point(v,0,d);return [x,z];};
const bound=x=>Math.max(0,Math.min(1,x));
export const bayDepths=[0,4,8,...Array.from({length:12},(_,i)=>8+(s.run-8)*(i+1)/12)];
export const sideAt=d=>s.darkEnd+(s.length-s.darkEnd)*bound((d-8)/(s.run-8));
export function metalRoof(v,d){
  const measured=v<s.darkStart?10.39-(10.39-10.01)*bound(v/s.darkStart):10.01+.66*bound((v-s.darkStart)/(s.darkEnd-s.darkStart));
  return measured+(s.roof-measured)*bound((d-8)/(s.run-8));
}
export const canopyRoof=v=>8.83+.069*(v-s.darkEnd);
const rect=(l,r,a,b)=>[xy(l,a),xy(r,a),xy(r,b),xy(l,b)];
const signedSide={...s,north:south,south:xy(L,s.run),length:Math.hypot(...vector)*s.run/(vector[0]*s.axis[1]-vector[1]*s.axis[0]),
 axis:vector.map(q=>q/Math.hypot(...vector))};
// The two boxed metal relief courses each run the entire 210 m side. Their
// vertices are independent of the masonry and glass. Move their street ends
// back to the first unchanged structural bay, retaining the original end faces.
export function trimPier17Relief(geometry){
  const range=geometry.userData.fcBuildings?.find(([key])=>key===s.building);
  const position=geometry.attributes.position,index=geometry.getIndex();
  if(!range||!position||!index)return;
  const saved=new Map(),corners=new Set();
  const [dx,,dz]=pier17Point(0,0,1),axisX=dx-north[0],axisZ=dz-north[1];
  const sample=i=>{
    const x=position.getX(i),z=position.getZ(i),[v,d]=pier17Local(x,z);return {i,x,z,v,d,y:position.getY(i)};
  };
  // Identify the source prisms by their two signed end planes and Y band;
  // their end-cap triangles use duplicate coordinates for flat normals.
  for(let k=range[1];k<range[1]+range[2];k+=3){
    const points=[0,1,2].map(j=>sample(index.getX(k+j)));
    if(points.some(p=>Math.abs(p.v-L)>.36||p.y<s.roof-.62||p.y>s.roof+.01))continue;
    if(!points.some(p=>Math.abs(p.d)<.15)||!points.some(p=>p.d>180))continue;
    for(const p of points)if(Math.abs(p.d)<.15)corners.add([p.x,p.y,p.z].join('/'));
  }
  if(!corners.size)return;
  for(let k=range[1];k<range[1]+range[2];k++){
    const i=index.getX(k);if(saved.has(i))continue;
    const p=sample(i);if(!corners.has([p.x,p.y,p.z].join('/')))continue;
    saved.set(i,[p.x,p.y,p.z]);position.setXYZ(i,p.x+axisX*(s.run-p.d),p.y,p.z+axisZ*(s.run-p.d));
  }
  position.needsUpdate=true;
  return ()=>{for(const [i,v] of saved)position.setXYZ(i,...v);position.needsUpdate=true;};
}
export const pier17Relief=tile=>trackStockRelief(tile,geo=>{
  const trim=trimPier17Relief(geo),a=maskEntryRelief(geo,s,s),b=maskEntryRelief(geo,{...signedSide,length:signedSide.length-.20},s);
  return ()=>{b?.();a?.();trim?.();};
});
export function pier17Ground(v,d,ground){
  const [x,z]=xy(v,d),h=ground(x,z);
  const mix=bound(Math.min(v,s.canopyEnd-v)/.95)*bound((d+4.4)/2.8)*bound((s.run-d)/2.4);
  return h+.012+(s.grade-h-.012)*mix;
}
export function pier17Floor(x,z,ground){
  if(Math.abs(x-north[0])>24||Math.abs(z-north[1])>23)return null;
  const [v,d]=pier17Local(x,z);
  if(v<0||v>s.canopyEnd||d< -4.40||d>s.run)return null;
  if(d>0&&!(v>=s.door[0]&&v<=s.door[1]&&d<=s.leaf+.03)&&v<sideAt(d))return null;
  return pier17Ground(v,d,ground);
}
export function pier17FootWorld(world){
  const matches=nearbyBuildings(world,...north,.48),host=matches.find(b=>b.id===s.building),edge=registeredFootEdge(host,s);
  if(edge<0||matches.some(b=>b.id===s.building+'-pier17-roof-0'))return world;
  const ring=host.footprint.slice();ring.splice(edge+1,1,xy(0,s.run),xy(L,s.run));
  const pieces=[{...host,footprint:ring}];
  const add=(id,footprint,y,low)=>pieces.push({...host,id:s.building+'-pier17-'+id,footprint,topY:y,...(low==null?{}:{underY:low})});
  // Ground-level volume, including the actual setback of the closed double
  // leaf and the side path through the first cable-supported canopy bay.
  const [a,b]=s.door,front=[[0,0],[a,0],[a,s.leaf-.056],[b,s.leaf-.056],[b,0],[s.darkEnd,0],[s.darkEnd,8],[L,s.run],[0,s.run]];
  add('workshop',front.map(([v,d])=>xy(v,d)),s.doorHead);
  add('door-head',rect(a,b,0,s.leaf),s.doorHead+.34,s.doorHead);
  let n=0;
  // Support prisms are level. The steep 1.54 m north shoulder requires
  // smaller station intervals; only the rear transition changes along depth.
  const stations=[...Array.from({length:20},(_,k)=>s.darkStart*k/20),s.darkStart,3,5,7,9,11,13,s.darkEnd];
  const depths=[0,8,...Array.from({length:18},(_,k)=>8+(s.run-8)*(k+1)/18)];
  for(let j=0;j<depths.length-1;j++){
    const d=depths[j],e=depths[j+1];
    for(let i=1;i<stations.length;i++){
      const l=stations[i-1],r=stations[i],last=i===stations.length-1;
      const footprint=[xy(l,d),xy(last?sideAt(d):r,d),xy(last?sideAt(e):r,e),xy(l,e)];
      const y=metalRoof((l+r)*.5,(d+e)*.5);
      add('roof-'+n++,footprint,y,s.doorHead-.015);
    }
    for(let i=0;i<4;i++){
      const frac=i/4,frac1=(i+1)/4,at=(depth,t)=>sideAt(depth)+(s.canopyEnd-sideAt(depth))*t;
      const y=canopyRoof(at((d+e)/2,(frac+frac1)/2));
      add('canopy-'+j+'-'+i,[xy(at(d,frac),d),xy(at(d,frac1),d),xy(at(e,frac1),e),xy(at(e,frac),e)],y,y-.28);
    }
  }
  // The narrow coping is a distinct support at the top of the wall.
  for(let i=0;i<22;i++){
    const a=s.darkStart+(s.darkEnd-s.darkStart)*i/22,b=s.darkStart+(s.darkEnd-s.darkStart)*(i+1)/22;
    add('coping-'+i,rect(a,b,-.041,.19),metalRoof((a+b)/2,0)+.136,metalRoof((a+b)/2,0)-.05);
  }
  const next=replaceFootBuilding(world,host,pieces);
  return {...next,walkableGround:(x,z)=>pier17Floor(x,z,(x,z)=>meshGroundHeight(world,x,z))??world.walkableGround?.(x,z)};
}

const sides=[v=>v.u+.002,v=>L+.002-v.u,v=>v.d+.022,v=>s.run-v.d];
function split(poly,f){
  const yes=[],no=[];
  if(!poly.length)return [yes,no];
  let p=poly.at(-1),a=f(p);
  for(const q of poly){
    const b=f(q);
    if((a>=0)!==(b>=0)){
      const t=a/(a-b),v={u:p.u+(q.u-p.u)*t,d:p.d+(q.d-p.d)*t,p:p.p.clone().lerp(q.p,t),w:p.w.map((n,i)=>n+(q.w[i]-n)*t)};
      yes.push(v);no.push(v);
    }
    (b>=0?yes:no).push(q);p=q;a=b;
  }
  return [yes,no];
}
export function pier17Cut(tile,geo,matrix,section){
  const survey=section?.site??s,local=section?.local??pier17Local,end=survey.length,edgeStation=section?.sideStation??L,limits=section?.limits??sides;
  if(tile!==survey.tile)return null;
  const range=geo.userData.fcBuildings?.find(([key])=>key===survey.building),ix=geo.getIndex(),p=geo.attributes.position,facade=geo.attributes._facade;
  if(!range||!ix||!p||!facade)return null;
  const [,start,count]=range,inv=matrix.clone().invert(),slots=[],newVertices=[],newIndices=[];let front=0,side=0,roof=0;
  for(let k=start;k<start+count;k+=3){
    const ids=[ix.getX(k),ix.getX(k+1),ix.getX(k+2)];if(new Set(ids).size<3)continue;
    const poly=ids.map((i,j)=>{
      const vv=new Vector3().fromBufferAttribute(p,i).applyMatrix4(matrix),[u,d]=local(vv.x,vv.z);return {p:vv,u,d,w:[+(j===0),+(j===1),+(j===2)]};
    });
    const segments=section?.wallSegments;
    const whole=segments?segments.some(([a,b])=>poly.every(q=>Math.hypot(q.u-a[0],q.d-a[1])<.036||Math.hypot(q.u-b[0],q.d-b[1])<.036)):poly.every(q=>Math.abs(q.d)<.04)&&poly.some(q=>Math.abs(q.u)<.04)&&poly.some(q=>Math.abs(q.u-end)<.04);
    const flank=segments?false:section?.sideMatch?section.sideMatch(poly):poly.every(q=>Math.abs(q.u-edgeStation)<.045)&&poly.some(q=>q.d>survey.run+20)&&poly.some(q=>Math.abs(q.d)<.04);
    const top=facade.getW(ids[0])>.5;
    if(!top&&!whole&&!flank)continue;
    if(whole&&!top)front++;
    let within=poly;const outside=[];
    for(const f of top?limits:flank?[v=>survey.run-v.d]:(section?.frontLimits??[])){
      const [yes,no]=split(within,f);within=yes;if(no.length>=3)outside.push(no);
    }
    if(within.length<3)continue;
    slots.push(k);
    if(top)roof++;else if(flank&&!whole)side++;
    for(const tile of outside){
      const first=p.count+newVertices.length;
      for(const v of tile)newVertices.push({p:v.p.clone().applyMatrix4(inv),w:v.w,ids});
      for(let j=1;j+1<tile.length;j++)newIndices.push(first,first+j,first+j+1);
    }
  }
  if(!slots.length||front!==(section?.wallSegments?.length??1)*2||side!==(section?.wallSegments?0:2)||(!roof&&section?.requireRoof!==false))return null;
  return ()=>{
    // Other façades have already applied their own cuts in this same parcel.
    // Preserve their live indices when appending the clipped stock fragments.
    const index=geo.getIndex();
    for(const k of slots){index.setX(k+1,index.getX(k));index.setX(k+2,index.getX(k));}
    for(const [name,old] of Object.entries(geo.attributes)){
      const Type=name==='position'?Float32Array:old.array.constructor,up=new BufferAttribute(new Type((old.count+newVertices.length)*old.itemSize),old.itemSize,old.normalized);
      for(let i=0;i<old.count;i++)for(let c=0;c<old.itemSize;c++)up.setComponent(i,c,old.getComponent(i,c));
      newVertices.forEach((v,j)=>{
        const i=old.count+j;if(name==='position')up.setXYZ(i,v.p.x,v.p.y,v.p.z);
        else for(let c=0;c<old.itemSize;c++)up.setComponent(i,c,v.w.reduce((sum,w,k)=>sum+w*old.getComponent(v.ids[k],c),0));
      });geo.setAttribute(name,up);
    }
    const end=start+count;geo.setIndex([...index.array.slice(0,end),...newIndices,...index.array.slice(end)]);
    geo.userData.fcBuildings=geo.userData.fcBuildings.map(([key,at,n])=>[key,at>=end?at+newIndices.length:at,key===survey.building?n+newIndices.length:n]);
    geo.computeBoundingSphere();
  };
}

// The two back-to-wall seats remain independent, knockable kit instances.
export const pier17BenchSites=[3.85,6.75].map((v,i)=>{
  const [x,,z]=pier17Point(v,0,-.62);
  return {kind:'bench-city',id:'pier17-workshop-seat-'+i,x,z,y:s.grade,heading:Math.atan2(-s.axis[1],-s.axis[0])};
});

export function paintPier17Seats(placements){
  const ids=pier17BenchSites.map(s=>s.id);
  for(const seat of placements)if(ids.includes(seat.id))seat.tint.setRGB(7.8,6.1,7.3);
}

// Keep the original long-side bay allocations, clipping their output only at
// the surveyed end of the short canopy section. The rest of edge 5 is shared.
export function behindPier17Canopy(builder,depth=p=>pier17Local(p[0],p[2])[1]-s.run){
  function face(vertices,color){
    if(vertices.every(p=>depth(p)>=0)){builder[vertices.length===4?'quad':'tri'](...vertices,color);return;}
    const clipped=[];let p=vertices.at(-1),a=depth(p);
    for(const q of vertices){
      const b=depth(q);if((a>=0)!==(b>=0)){const t=a/(a-b);clipped.push(p.map((n,i)=>n+(q[i]-n)*t));}
      if(b>=0)clipped.push(q);
      p=q;a=b;
    }
    for(let k=2;k<clipped.length;k++)builder.tri(clipped[0],clipped[k-1],clipped[k],color);
  }
  return {quad:(a,b,c,d,color)=>face([a,b,c,d],color),tri:(a,b,c,color)=>face([a,b,c],color)};
}
