import * as T from 'three';
import {Builder,rgb} from '../marina-landmarks/geometry.js';
import {meshGroundHeight} from '../../src/sim/world.ts';
import {planting} from './vegetation.js';
import {cableCar} from './cable-car.js';
import {addParkSign} from './park-sign.js';
import {station, gardens, beds, parkPaths, parkTrees, stationApron, platform, tracks, queue,
  gardenFence, turntable, tableRadius, carPlaces, kiosk, hutPlaces} from './turnaround-site.mjs';

const paving=rgb('#c0b8a2'),border=rgb('#a5a598'),iron=rgb('#41463d'),silver=rgb('#a5aba5');
const wood=rgb('#736456'),white=rgb('#deddd2'),hutGray=rgb('#777b6e'),base=rgb('#c6c5b8');
const light=rgb('#eee4cf'),mulch=rgb('#726c56'),sand=rgb('#aaa596');
const standard=new T.MeshStandardMaterial({vertexColors:true,roughness:.86});
const mix=(a,b,t)=>a+(b-a)*t;
function mesh(kit,mat=standard){
  const m=new T.Mesh(kit.geometry(),mat);m.receiveShadow=true;return m;
}
function textured(kit,url,uv,repeat,normalUrl){
  const texture=typeof document==='undefined'?null:new T.TextureLoader().load(url);
  if(texture){texture.colorSpace=T.SRGBColorSpace;texture.anisotropy=8;
    if(repeat)texture.wrapS=texture.wrapT=T.RepeatWrapping;}
  const normal=normalUrl&&typeof document!=='undefined'?new T.TextureLoader().load(normalUrl):null;
  if(normal){normal.anisotropy=8;if(repeat)normal.wrapS=normal.wrapT=T.RepeatWrapping;}
  const result=mesh(kit,new T.MeshStandardMaterial({map:texture,roughness:.96,...(normal?{normalMap:normal}:{})}));
  const g=result.geometry,p=g.attributes.position,coords=[];
  for(let i=0;i<p.count;i++)coords.push(...uv(p.getX(i),p.getZ(i)));
  g.setAttribute('uv',new T.Float32BufferAttribute(coords,2));
  return result;
}
function rails(kit,ground,line,widths){
  for(let i=1;i<line.length;i++){
    const a=line[i-1],b=line[i],d=Math.hypot(b[0]-a[0],b[1]-a[1]);
    const nx=-(b[1]-a[1])/d,nz=(b[0]-a[0])/d;
    for(const [offset,width,col] of widths){
      const s=p=>[p[0]+nx*offset,p[1]+nz*offset];
      kit.stripe(s(a),s(b),width,ground,.414,col,.75);
    }
  }
}
function ironFence(kit,line,ground,solid,collision){
  for(let i=1;i<line.length;i++){
    const a=line[i-1],b=line[i],len=Math.hypot(a[0]-b[0],a[1]-b[1]);
    const div=Math.ceil(len/(solid?2.25:2.75));
    for(let s=0;s<div;s++){
      const pos=t=>[mix(a[0],b[0],t/div),mix(a[1],b[1],t/div)],l=pos(s),r=pos(s+1);
      const y=ground(...l)+.32,y1=ground(...r)+.32;
      kit.cylinder(l[0],y,l[1],.050,1.0,iron,6);
      for(const h of solid?[.16,.90]:[.86])kit.rod([l[0],y+h,l[1]],[r[0],y1+h,r[1]],.028,iron,6);
      if(solid)for(let j=1;j<9;j++){
        const t=pos(s+j/9);kit.cylinder(t[0],ground(...t)+.41,t[1],.014,.87,iron,4);
      }
      collision.push([l,r,.085]);
    }
  }
}
function pavilion(kit,center,ground,large){
  const [x,z]=center,n=large?8:4,r=large?3.22:1.46,y=ground(x,z)+.32;
  const point=(i,rad)=>{const a=i*2*Math.PI/n+(large?.15:.12);return [x+Math.cos(a)*rad,z+Math.sin(a)*rad];};
  const ring=Array.from({length:n},(_,i)=>point(i,r));
  const eave=large?2.74:2.28, ridge=large?4.10:3.18;
  kit.prism(ring,y-.16,y+eave,base,{top:base});
  for(let i=0;i<n;i++){
    const a=ring[i],b=ring[(i+1)%n],outer=point(i,r+.25),outerEnd=point(i+1,r+.25),top=point(i,r*.20),topEnd=point(i+1,r*.20);
    const lerp=t=>[mix(a[0],b[0],t)+(a[0]+b[0]-x*2)*.002,mix(a[1],b[1],t)+(a[1]+b[1]-z*2)*.002];
    kit.beam(...[a[0],y+eave-.10,a[1]],b[0],y+eave-.10,b[1],.12,.13,white);
    const c=lerp(.13),d=lerp(.87);
    kit.beam(c[0],y+.35,c[1],d[0],y+.35,d[1],.048,1.55,large?hutGray:light);
    for(const t of [.15,.5,.85]){const p=lerp(t);kit.cylinder(p[0],y+.25,p[1],.035,eave-.43,white,6);}
    kit.quadFacing([outer[0],y+eave,outer[1]],[outerEnd[0],y+eave,outerEnd[1]],[topEnd[0],y+ridge,topEnd[1]],[top[0],y+ridge,top[1]],large?rgb('#dddacc'):hutGray,[0,1,0]);
    kit.rod([outer[0],y+eave+.015,outer[1]],[top[0],y+ridge+.015,top[1]],.027,large?white:border,6);
  }
  kit.cylinder(x,y+ridge-.01,z,r*.19,.13,white,n);
  if(!large)kit.box(x,y+ridge+.12,z,.40,.39,.25,.15,white);
}
function table(kit,ground){
  const [x,z]=turntable,r=tableRadius;
  kit.disc(x,z,0,r,ground,.415,wood,66);
  kit.disc(x,z,r-.13,r+.09,ground,.430,silver,68);
  const axis=.76,c=Math.cos(axis),s=Math.sin(axis);
  const place=(u,v)=>[x+c*u+s*v,z-s*u+c*v];
  for(let i=-16;i<=16;i++){
    const u=i*.269,length=Math.sqrt((r-.15)**2-u*u);
    kit.stripe(place(u,-length),place(u,length),.025,ground,.433,iron,.72);
  }
  for(const off of [-.535,0,.535])kit.stripe(place(off,-r),place(off,r),off===0?.051:.079,ground,.448,off===0?iron:silver,.70);
}
function contactPatches(ground,line){
  const kit=new Builder(),coords=[];
  function stamp(x,z,yaw,width,length,lift){
    const c=Math.cos(yaw),s=Math.sin(yaw),start=kit.p.length;
    const ring=[[-1,-1],[1,-1],[1,1],[-1,1]].map(([u,v])=>[x+c*u*width/2+s*v*length/2,z-s*u*width/2+c*v*length/2]);
    kit.drape(ring,ground,lift,light,1.2);
    for(let i=start;i<kit.p.length;i+=3){
      const dx=kit.p[i]-x,dz=kit.p[i+2]-z;coords.push(.5+(c*dx-s*dz)/width,.5+(s*dx+c*dz)/length);
    }
  }
  if(!line)for(const {center:[x,z],yaw} of carPlaces)stamp(x,z,yaw,2.78,8.72,.451);
  for(const [,x,z,,h] of parkTrees)stamp(x,z,.4,h*.98,h*.99,.446);
  const g=kit.geometry();g.setAttribute('uv',new T.Float32BufferAttribute(coords,2));
  const map=typeof document==='undefined'?null:new T.TextureLoader().load(new URL('./contact.webp',import.meta.url).href);
  const shadow=new T.Mesh(g,new T.MeshBasicMaterial({map,color:0x706557,transparent:true,opacity:.47,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-1}));
  shadow.name='Contact shade beneath the two parked cars and tree crowns';return shadow;
}

function shelterColliders(fixed,line){
  for(const [c,r] of [[kiosk,3.0],...hutPlaces.map(c=>[c,1.12])])fixed.push({x:c[0],z:c[1],r,person:false});
  if(!line)for(const {center:[x,z],yaw} of carPlaces){
    const sx=Math.sin(yaw),sz=Math.cos(yaw);
    for(let t=-3.32;t<=3.35;t+=1.11)fixed.push({x:x+t*sx,z:z+t*sz,r:1.09,person:false});
  }
}
// options.line: the moving Powell–Hyde line (waterfront/cable-car) draws the rails, the
// turning table and the cars, so the site leaves out its own rails, table deck and parked cars.
export function addTurnaround(scene,world,{line=false}={}){
  const ground=(x,z)=>meshGroundHeight(world,x,z);
  const group=new T.Group();group.name='Hyde and Beach turnaround and Victorian Park';scene.add(group);
  const surface=new Builder(),turf=new Builder(),cobbles=new Builder(),details=new Builder(),fence=[],fixed=[];
  surface.drape(parkPaths,ground,.255,paving,2.1);
  surface.drape(stationApron,ground,.294,paving,1.4);
  for(const ring of gardens)turf.drape(ring,ground,.319,white,1.85);
  for(const ring of beds){surface.drape(ring,ground,.34,mulch,1.1);surface.outline(ring,.11,ground,.355,border);}
  cobbles.drape(platform,ground,.378,white,1.20);
  const railBed=tracks[0];
  for(let i=1;i<railBed.length;i++){
    if(i>6)surface.stripe(railBed[i-1],railBed[i],3.1,ground,.369,sand,.70);
  }
  if(!line)for(const track of tracks)rails(details,ground,track,[[-.535,.079,silver],[0,.054,iron],[.535,.079,silver]]);
  // Yellow stop markings cross the boarded track on the SE platform.
  const warn=rgb('#c99a50');
  for(const [u,v] of [[550,400],[541,394],[410,308]]){
    const a=station(u-4,v+5),b=station(u+2,v-4);details.stripe(a,b,.62,ground,.418,warn,.5);
  }
  if(!line)table(details,ground);ironFence(details,queue,ground,false,fence);ironFence(details,gardenFence,ground,true,fence);
  pavilion(details,kiosk,ground,true);for(const c of hutPlaces)pavilion(details,c,ground,false);
  for(const bed of beds)surface.drape(bed,ground,.31,mulch,1.15);
  shelterColliders(fixed,line);
  // The Maritime National Historical Park entrance sign in its bed at the park's Hyde and Jefferson tip.
  const entrance=addParkSign(details,group,ground);
  for(const [,x,z,,h] of parkTrees)fixed.push({x,z,r:h*.034,person:false});
  group.add(mesh(surface),textured(turf,new URL('./aquatic-lawns.webp',import.meta.url).href,(x,z)=>[((x+2740)*3-380)/740,1-((z+1750)*3-1220)/430],false));
  group.add(textured(cobbles,new URL('./cobblestones.webp',import.meta.url).href,(x,z)=>[(x*.59-z*.81)/1.9,(x*.81+z*.59)/3.8],true,new URL('./cobblestones-normal.webp',import.meta.url).href));
  const near=mesh(details);near.castShadow=true;group.add(near,planting(ground),contactPatches(ground,line));
  if(!line)for(const {center:[x,z],yaw,number} of carPlaces){
    const carriage=new T.LOD();carriage.position.set(x,ground(x,z)+.435,z);
    carriage.rotation.order='YXZ';carriage.rotation.y=yaw;
    const sx=Math.sin(yaw),sz=Math.cos(yaw);
    carriage.rotation.x=-Math.atan2(ground(x+sx*3,z+sz*3)-ground(x-sx*3,z-sz*3),6);
    carriage.addLevel(cableCar(number,true),0);carriage.addLevel(cableCar(number,false),110,.14);
    group.add(carriage);
  }
  function nearby(p){
    if(p.x< -2449||p.x> -2381||p.z< -1313||p.z> -1244)return entrance.nearby(p);
    const out=fixed.filter(o=>Math.abs(p.x-o.x)<7&&Math.abs(p.z-o.z)<7);
    for(const [a,b,r] of fence){
      const dx=b[0]-a[0],dz=b[1]-a[1],t=Math.max(0,Math.min(1,((p.x-a[0])*dx+(p.z-a[1])*dz)/(dx*dx+dz*dz)));
      const x=a[0]+t*dx,z=a[1]+t*dz;if(Math.hypot(p.x-x,p.z-z)<4)out.push({x,z,r,person:false});
    }
    out.push(...entrance.nearby(p));
    return out;
  }
  return {group,nearby,replacedBuildings:world.tiles.flatMap(t=>t.turnaroundSources??[])};
}
