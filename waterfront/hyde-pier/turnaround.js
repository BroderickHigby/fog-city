import * as T from 'three';
import {Builder,rgb} from '../marina-landmarks/geometry.js';
import {meshGroundHeight} from '../../src/sim/world.ts';
import {plantingSteps} from './vegetation.js';
import {cableCar} from './cable-car.js';
import {addParkSign} from './park-sign.js';
import {personParts,CLOTHES,SKIN} from '../cable-car/model.js';
import {standingCrowd} from '../park-life/near-crowd.js';
import {runSteps} from '../air-perf/steps.mjs';
import {station, gardens, beds, parkPaths, parkTrees, stationApron, platform, tracks, queue,
  gardenFence, turntable, tableRadius, carPlaces, kiosk, hutPlaces} from './turnaround-site.mjs';

const paving=rgb('#c0b8a2'),border=rgb('#a5a598'),iron=rgb('#41463d'),silver=rgb('#a5aba5');
const wood=rgb('#736456'),white=rgb('#deddd2');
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
  const result=mesh(kit,new T.MeshStandardMaterial({map:texture,roughness:.96,color:normal?0xc4bcae:0xffffff,...(normal?{normalMap:normal,normalScale:new T.Vector2(1.4,1.4)}:{})}));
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
  // Queue rails: black iron posts with ball caps, a top rail and a mid rail (photographs of the
  // Hyde and Beach queue); the garden fence keeps its pickets.
  const green=rgb('#262826');
  for(let i=1;i<line.length;i++){
    const a=line[i-1],b=line[i],len=Math.hypot(a[0]-b[0],a[1]-b[1]);
    const div=Math.ceil(len/(solid?2.25:2.2));
    for(let s=0;s<div;s++){
      const pos=t=>[mix(a[0],b[0],t/div),mix(a[1],b[1],t/div)],l=pos(s),r=pos(s+1);
      const y=ground(...l)+.32,y1=ground(...r)+.32;
      kit.cylinder(l[0],y,l[1],solid?.050:.042,solid?1.0:1.06,solid?iron:green,6);
      if(!solid)kit.ball(l[0],y+1.10,l[1],.055,green,1,0);
      for(const h of solid?[.16,.90]:[.50,1.0])kit.rod([l[0],y+h,l[1]],[r[0],y1+h,r[1]],solid?.028:.024,solid?iron:green,6);
      if(solid)for(let j=1;j<9;j++){
        const t=pos(s+j/9);kit.cylinder(t[0],ground(...t)+.41,t[1],.014,.87,iron,4);
      }
      collision.push([l,r,.085]);
    }
  }
}
/** The queue's second rail, 1.15 m to the platform side, so riders stand between two rails. */
function offsetLine(line,d){
  return line.map((p,i)=>{
    const a=line[Math.max(0,i-1)],b=line[Math.min(line.length-1,i+1)],l=Math.hypot(b[0]-a[0],b[1]-a[1])||1;
    return [p[0]-(b[1]-a[1])/l*d,p[1]+(b[0]-a[0])/l*d];
  });
}
/** A low granite kerb round a lawn or bed, standing 0.14 m above the paving. */
function kerb(kit,ring,ground,col){
  for(let i=0;i<ring.length;i++){
    const a=ring[i],b=ring[(i+1)%ring.length];
    kit.beam(a[0],ground(...a)+.20,a[1],b[0],ground(...b)+.20,b[1],.2,.26,col);
  }
}
function pavilion(kit,center,ground,large){
  const [x,z]=center,n=large?8:4,r=large?3.22:1.46,y=ground(x,z)+.32;
  const point=(i,rad)=>{const a=i*2*Math.PI/n+(large?.15:.12);return [x+Math.cos(a)*rad,z+Math.sin(a)*rad];};
  const ring=Array.from({length:n},(_,i)=>point(i,r));
  const eave=large?2.74:2.28, ridge=large?4.10:3.18;
  kit.prism(ring,y-.16,y+eave,KIOSK_WALL,{top:KIOSK_WALL});
  for(let i=0;i<n;i++){
    const a=ring[i],b=ring[(i+1)%n],outer=point(i,r+.25),outerEnd=point(i+1,r+.25),top=point(i,r*.20),topEnd=point(i+1,r*.20);
    const lerp=t=>[mix(a[0],b[0],t)+(a[0]+b[0]-x*2)*.002,mix(a[1],b[1],t)+(a[1]+b[1]-z*2)*.002];
    kit.beam(...[a[0],y+eave-.10,a[1]],b[0],y+eave-.10,b[1],.12,.13,white);
    const c=lerp(.13),d=lerp(.87);
    kit.beam(c[0],y+.35,c[1],d[0],y+.35,d[1],.048,1.55,KIOSK_PANEL);
    for(const t of [.15,.5,.85]){const p=lerp(t);kit.cylinder(p[0],y+.25,p[1],.035,eave-.43,white,6);}
    // The kiosk and both huts have dark green shingle hipped roofs (refs/ref-1.jpg).
    kit.quadFacing([outer[0],y+eave,outer[1]],[outerEnd[0],y+eave,outerEnd[1]],[topEnd[0],y+ridge,topEnd[1]],[top[0],y+ridge,top[1]],KIOSK_ROOF,[0,1,0]);
    kit.rod([outer[0],y+eave+.015,outer[1]],[top[0],y+ridge+.015,top[1]],.027,large?white:border,6);
  }
  if(!large)for(let i=0;i<n;i++){
    // Each face of the small huts: a glazed upper sash, and a door on the face to the platform.
    const a=ring[i],b=ring[(i+1)%n],p=t=>[mix(a[0],b[0],t),mix(a[1],b[1],t)],u=p(.3),v=p(.7);
    kit.beam(u[0],y+1.30,u[1],v[0],y+1.30,v[1],.07,.52,rgb('#55666c'));
    kit.beam(u[0],y+1.26,u[1],v[0],y+1.26,v[1],.09,.05,white);
    if(i===0){const d0=p(.36),d1=p(.64);kit.beam(d0[0],y+.02,d0[1],d1[0],y+.02,d1[1],.08,1.0,rgb('#35473b'));}
  }
  kit.cylinder(x,y+ridge-.01,z,r*.19,.13,white,n);
  if(!large)kit.box(x,y+ridge+.12,z,.40,.39,.25,.15,white);
  if(large){
    // The white balustrade on the kiosk's cap: a 0.9 m square, 0.45 m high, four corner posts.
    const b=.9,hb=.45,y0=y+ridge+.12,q=b/2-.04;
    kit.box(x,y0-.02,z,b+.08,b+.08,.06,0,white);
    for(const [sx,sz] of [[-1,-1],[1,-1],[1,1],[-1,1]])kit.box(x+sx*q,y0,z+sz*q,.08,.08,hb+.04,0,white);
    for(const [ax,az,bx,bz] of [[-q,-q,q,-q],[q,-q,q,q],[q,q,-q,q],[-q,q,-q,-q]]){
      kit.beam(x+ax,y0+hb-.03,z+az,x+bx,y0+hb-.03,z+bz,.07,.06,white);
      for(const t of [.3,.5,.7])kit.cylinder(x+mix(ax,bx,t),y0,z+mix(az,bz,t),.022,hb-.03,white,5);
    }
  }
}
const KIOSK_ROOF=rgb('#2f4030'),KIOSK_WALL=rgb('#ece2cf'),KIOSK_PANEL=rgb('#e2cdbf');
/** Riders waiting in the queue rails beyond the cable-car line's own first eleven (0.4 to 9.6 m):
 *  [x, z, heading] every 1.2 m from 10.5 m to the head of the queue, between the two rails. */
export function queueRiders(line=queue,start=10.5,step=1.2){
  const out=[];let left=start,k=0;
  for(let i=1;i<line.length;i++){
    const a=line[i-1],b=line[i],l=Math.hypot(b[0]-a[0],b[1]-a[1]),ux=(b[0]-a[0])/l,uz=(b[1]-a[1])/l;
    for(;left<l;left+=step,k++){
      const across=.42+.36*((k*7919%13)/12),jog=((k*104729%11)/10-.5)*.3;
      const x=a[0]+ux*(left+jog)-uz*across,z=a[1]+uz*(left+jog)+ux*across;
      out.push([x,z,Math.atan2(-ux,uz)+((k*31%7)/6-.5)*.9]);
    }
    left-=l;
  }
  return out;
}
function riders(ground,list){
  const parts=personParts().standing,mat=new T.MeshStandardMaterial({vertexColors:true,roughness:.82});
  const group=new T.Group();group.name='Riders waiting in the Hyde and Beach queue';
  const pose=new T.Object3D(),col=new T.Color();
  for(const [part,geometry] of [['clothes',parts.clothes],['skin',parts.skin]]){
    const m=new T.InstancedMesh(geometry,mat,list.length);
    list.forEach(([x,z,yaw],i)=>{
      pose.position.set(x,ground(x,z)+.38,z);pose.rotation.set(0,-yaw,0);pose.scale.setScalar(.9+(i*37%10)/50);
      pose.updateMatrix();m.setMatrixAt(i,pose.matrix);
      m.setColorAt(i,col.set(part==='skin'?SKIN[(i*5+1)%SKIN.length]:CLOTHES[(i*7+5)%CLOTHES.length]));
    });
    m.castShadow=part==='clothes';m.computeBoundingSphere();group.add(m);
  }
  return group;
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
export const addTurnaround=(...given)=>runSteps(turnaroundSteps(...given));
/** The same in steps (air-perf/steps.mjs): the wharf is built after the loading photo (wharf/index.js). */
export function* turnaroundSteps(scene,world,{line=false}={}){
  const ground=(x,z)=>meshGroundHeight(world,x,z);
  const group=new T.Group();group.name='Hyde and Beach turnaround and Victorian Park';scene.add(group);
  const surface=new Builder(),turf=new Builder(),cobbles=new Builder(),details=new Builder(),fence=[],fixed=[];
  surface.drape(parkPaths,ground,.255,paving,2.1);
  yield;
  surface.drape(stationApron,ground,.294,paving,1.4);
  yield;
  for(const ring of gardens){turf.drape(ring,ground,.319,white,1.85);kerb(details,ring,ground,rgb('#a29d91'));yield;}
  for(const ring of beds){surface.drape(ring,ground,.34,mulch,1.1);surface.outline(ring,.11,ground,.355,border);}
  yield;
  cobbles.drape(platform,ground,.378,white,1.20);
  yield;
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
  if(!line)table(details,ground);
  yield;
  ironFence(details,queue,ground,false,fence);ironFence(details,offsetLine(queue,1.15),ground,false,fence);
  yield;
  ironFence(details,gardenFence,ground,true,fence);
  yield;
  pavilion(details,kiosk,ground,true);for(const c of hutPlaces)pavilion(details,c,ground,false);
  for(const bed of beds)surface.drape(bed,ground,.31,mulch,1.15);
  shelterColliders(fixed,line);
  yield;
  // The Maritime National Historical Park entrance sign in its bed at the park's Hyde and Jefferson tip.
  const entrance=addParkSign(details,group,ground);
  for(const [,x,z,,h] of parkTrees)fixed.push({x,z,r:h*.034,person:false});
  yield;
  group.add(mesh(surface));
  yield;
  group.add(textured(turf,new URL('./aquatic-lawns.webp',import.meta.url).href,(x,z)=>[((x+2740)*3-380)/740,1-((z+1750)*3-1220)/430],false));
  yield;
  group.add(textured(cobbles,new URL('./cobblestones.webp',import.meta.url).href,(x,z)=>[(x*.59-z*.81)/1.25,(x*.81+z*.59)/2.5],true,new URL('./cobblestones-normal.webp',import.meta.url).href));
  yield;
  const near=mesh(details);near.castShadow=true;
  yield;
  const plants=yield* plantingSteps(ground);
  yield;
  group.add(near,plants,contactPatches(ground,line));
  yield;
  const waiting=riders(ground,queueRiders());group.add(waiting);
  standingCrowd(group,'Riders waiting near',queueRiders().map(([x,z,heading],i)=>({x,y:ground(x,z)+.38,z,heading,seed:52000+i*1223})),queue[4],waiting);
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
  return {group,nearby,riders:waiting,replacedBuildings:world.tiles.flatMap(t=>t.turnaroundSources??[])};
}
